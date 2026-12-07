"""Follow a carried tea crate in the scroll comparison using normal player controls."""
import argparse
import hashlib
import json
from math import hypot
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def exercise(page, base, out):
    page.goto(base.rstrip("/") + "/viewer/?mission", wait_until="domcontentloaded")
    begin = page.locator("#missionBegin")
    begin.click(timeout=90_000)
    expect(begin).to_be_hidden()
    scroll = page.locator("#missionScroll")
    dialog = page.locator("#railRevealDialog")
    frame = page.frame_locator("#railRevealDialog iframe")
    follow = frame.locator("#railFollow")
    slider = frame.locator("#railPose")
    reports = {}

    def inspect():
        return page.evaluate("""() => {
            const {phase,view,crate,player,coins}=window.__scene.mission();
            return {phase,view,crate,player,coins};
        }""")

    def walk_forward_to(x):
        page.keyboard.down("w")
        try:
            page.wait_for_function("targetX => window.__scene.mission().player.x > targetX",
                                   arg=x, timeout=35_000)
        finally:
            page.keyboard.up("w")

    def show_reveal(from_scroll=False):
        if from_scroll and inspect()["view"] == "mission":
            scroll.click()
        page.locator("#missionRailReveal").click()
        expect(dialog).to_be_visible()
        expect(frame.locator("#railControls")).to_be_visible(timeout=30_000)
        expect(follow).to_be_checked()

    def close_reveal():
        dialog.get_by_role("button").click()
        expect(dialog).to_be_hidden()

    def return_to_walk():
        if inspect()["view"] == "missionScroll":
            scroll.click()
        assert inspect()["view"] == "mission"

    def image_hash(side):
        image = frame.locator(f"#rail{side}Detail").evaluate("canvas => canvas.toDataURL()")
        return hashlib.sha256(image.encode()).hexdigest()

    def capture(label):
        reports[label] = {**inspect(), "frame": int(slider.input_value()),
                          "p3_detail": image_hash("Right"), "b3_detail": image_hash("Left")}
        return reports[label]

    def pick_up():
        walk_forward_to(-72.40)
        page.keyboard.press("e")
        page.wait_for_function("window.__scene.mission().phase==='carrying'", timeout=20_000)

    def displaced_from(original, current):
        return hypot(current["crate"][0] - original["crate"][0],
                     current["crate"][2] - original["crate"][2])

    show_reveal()
    expect(slider).to_have_value("0")
    frame.locator("#railBaseline").select_option("b3_profile")
    original = capture("origin")
    page.screenshot(path=out / "origin-rail-reveal.jpg", quality=90)
    last_frame = int(slider.get_attribute("max"))
    assert last_frame > 1 and original["view"] == "mission"
    frame.locator("#railMove").click()
    expect(follow).not_to_be_checked()
    expect(slider).to_have_value(str(last_frame))
    preview = capture("free_replay")
    assert preview["crate"] == original["crate"] and preview["p3_detail"] != original["p3_detail"]
    follow.check()
    expect(slider).to_have_value("0")
    assert image_hash("Right") == original["p3_detail"]
    close_reveal()
    return_to_walk()

    pick_up()
    walk_forward_to(-66.8)
    show_reveal()
    expect(slider).not_to_have_value("0")
    moved = capture("carried")
    assert moved["phase"] == "carrying" and displaced_from(original, moved) > 3
    assert moved["p3_detail"] != original["p3_detail"] and moved["b3_detail"] != original["b3_detail"]
    page.screenshot(path=out / "carried-rail-reveal.jpg", quality=90)
    slider.press("Home")
    expect(follow).not_to_be_checked()
    expect(slider).to_have_value("0")
    assert image_hash("Right") == original["p3_detail"]
    follow.check()
    expect(slider).to_have_value(str(moved["frame"]))
    assert image_hash("Right") == moved["p3_detail"]
    close_reveal()

    page.locator("#missionRestart").click()
    page.get_by_role("button", name="确认重开", exact=True).click()
    begin.click(timeout=30_000)
    show_reveal(from_scroll=True)
    expect(slider).to_have_value("0")
    reset = capture("reset")
    assert reset["phase"] == "waiting" and reset["crate"] == original["crate"]
    assert reset["p3_detail"] == original["p3_detail"]
    close_reveal()
    return_to_walk()

    pick_up()
    walk_forward_to(-66.8)
    show_reveal()
    expect(slider).not_to_have_value("0")
    close_reveal()
    page.locator("#missionUndo").click()
    page.wait_for_function("window.__scene.mission().phase==='waiting'")
    show_reveal()
    expect(slider).to_have_value("0")
    undone = capture("undo")
    assert undone["crate"] == original["crate"] and undone["p3_detail"] == original["p3_detail"]
    close_reveal()
    return_to_walk()

    # Start a moving courier with the comparison already loaded. Observe the
    # slider in its own document so short-lived intermediate poses are captured
    # even when Playwright takes longer than one frame to query the iframe.
    page.locator("#missionRestart").click()
    page.get_by_role("button", name="确认重开", exact=True).click()
    begin.click()
    frame.locator("#railPosition").evaluate("""el => {
        window.seenCourierFrames = [];
        new MutationObserver(() => {
            if (parent.document.querySelector('#railRevealDialog').open &&
                parent.__scene.mission().phase === 'courier') {
                const n = Number(document.querySelector('#railPose').value);
                if (window.seenCourierFrames.at(-1) !== n) window.seenCourierFrames.push(n);
            }
        }).observe(el, {subtree:true, childList:true, characterData:true});
    }""")
    page.locator("#missionHire").click()
    show_reveal()
    page.wait_for_function("""max => {
      const trace = document.querySelector('#railRevealDialog iframe').contentWindow.seenCourierFrames;
      return trace.some(n => n > 0 && n < max) && trace.at(-1) === max;
    }""", arg=last_frame, timeout=15_000)
    courier = capture("courier")
    courier["observed_frames"] = slider.evaluate("() => window.seenCourierFrames")
    assert courier["phase"] == "courier" and courier["view"] == "mission"
    slider.press("Escape")
    expect(dialog).to_be_hidden()
    expect(page.locator("#missionRailReveal")).to_be_focused()
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://127.0.0.1:8132")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--chrome", default="/usr/bin/google-chrome")
    parser.add_argument("--hardware", action="store_true")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    flags = (["--enable-gpu", "--use-angle=gl", "--ozone-platform=x11"] if args.hardware else
             ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
    with sync_playwright() as api:
        browser = api.chromium.launch(executable_path=args.chrome, args=flags)
        page = browser.new_page(viewport={"width": 1360, "height": 850}, reduced_motion="reduce")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        results = exercise(page, args.base, args.out)
        assert not errors, errors
    (args.out / "rail-reveal.json").write_text(json.dumps(results, indent=2) + "\n")
    print({name: data["frame"] for name, data in results.items()})


if __name__ == "__main__":
    main()
