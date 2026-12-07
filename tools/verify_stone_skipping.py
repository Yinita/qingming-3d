"""Exercise a tap, charged releases and water/obstacle contacts on the actual canal."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://127.0.0.1:8132")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as api:
        browser = api.chromium.launch(executable_path="/usr/bin/google-chrome",
            args=["--enable-gpu", "--use-angle=gl", "--ozone-platform=x11"])
        page = browser.new_page(viewport={"width": 1280, "height": 780}, has_touch=True)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(args.base.rstrip("/") + "/viewer/?mission", wait_until="domcontentloaded")
        page.locator("#missionBegin").click(timeout=75000)
        page.locator("#missionBegin").wait_for(state="hidden")
        for key, condition in (("a", "__scene.mission().player.z < -43.60"),
                               ("w", "__scene.mission().player.x > -68.68")):
            page.keyboard.down(key)
            try:
                page.wait_for_function(condition, timeout=30000)
            finally:
                page.keyboard.up(key)

        button = page.locator("#missionPebble")
        meter = page.locator("#missionStoneCharge")
        expect(button).to_be_enabled()
        page.keyboard.press("f")
        page.wait_for_function("__scene.mission().water.contacts.totals.stone===1")

        page.keyboard.down("f")
        expect(meter).to_contain_text("腕稳", timeout=6000)
        page.keyboard.up("f")
        page.wait_for_function("__scene.mission().stones.tossCount===2 && !__scene.mission().stones.inFlight")
        trial = page.evaluate("""() => {
          const {stones,water}=__scene.mission();
          return {stones,contacts:water.contacts.totals.stone};
        }""")
        assert trial["stones"]["skips"] >= 1 and trial["contacts"] == trial["stones"]["skips"] + 2, trial
        page.screenshot(path=args.out / "skips.jpg", quality=92)

        # The normal mobile button must produce one throw, even with a compatibility click.
        fold = page.locator("#missionFold")
        fold.click()
        expect(fold).to_have_attribute("aria-expanded", "false")
        expect(button).to_be_hidden()
        prompt = page.locator("#missionContext")
        expect(prompt).to_contain_text("投石")
        point = prompt.bounding_box()
        x, y = point["x"] + point["width"] / 2, point["y"] + point["height"] / 2
        touch = page.context.new_cdp_session(page)
        touch.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        expect(meter).to_contain_text("腕稳", timeout=6000)
        touch.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        page.wait_for_function("__scene.mission().stones.tossCount===3 && !__scene.mission().stones.inFlight")
        page.keyboard.down("f")
        page.evaluate("window.dispatchEvent(new Event('blur'))")
        page.keyboard.up("f")
        assert page.evaluate("__scene.mission().stones.tossCount") == 3
        fold.click()
        expect(button).to_be_visible()

        # An island between two valid endpoints, a boat arriving after launch and
        # irregular frame delivery must all be handled by the same production solver.
        physics = page.evaluate("""async () => {
          const {buildPebbleToss}=await import('./bridge-pebbles.js');
          const {Group}=await import('three');
          function run(block, jump) {
            const events=[];
            let boat=false;
            const sim=buildPebbleToss(new Group(),()=>1,(x,z,t)=>events.push([x,t]),()=>0,
                x=>!boat && !(block==='bar' && x>3.5 && x<4));
            if(!sim.toss(0,.70,0,3,0,0,1)) throw Error('failed to launch');
            if(block==='boat') boat=true;
            if(jump) sim.update(5);
            else for(let i=0;i<=300;i++) sim.update(i/60);
            const {skips,lastPosition}=sim.inspect();
            sim.reset();
            if(sim.inspect().inFlight || sim.inspect().tossCount || sim.inspect().bestSkips)
              throw Error('reset left stale flight');
            return {events,skips,lastPosition};
          }
          return {fine:run('',false),coarse:run('',true),bar:run('bar',true),boat:run('boat',true)};
        }""")
        assert physics["fine"] == physics["coarse"], physics
        assert len(physics["bar"]["events"]) == 1 and physics["bar"]["skips"] == 0, physics
        assert not physics["boat"]["events"], physics
        assert not errors, errors
    summary = {"shore": trial, "physics": physics, "errors": errors}
    (args.out / "results.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(trial))


if __name__ == "__main__":
    main()
