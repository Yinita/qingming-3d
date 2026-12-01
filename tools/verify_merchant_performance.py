"""在真实交货路线中验证掌柜注视、说话、交接及画卷打断恢复。"""

import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", default="http://127.0.0.1:8137/viewer/?mission")
parser.add_argument("--out", required=True, type=Path)
parser.add_argument("--chrome", default="/usr/bin/google-chrome")
args = parser.parse_args()
args.out.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=args.chrome, headless=True,
        args=["--enable-gpu", "--use-angle=gl", "--ozone-platform=x11"],
    )
    page = browser.new_page(viewport={"width": 1600, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda item: errors.append(item.text) if item.type == "error" else None)
    page.goto(args.url, wait_until="domcontentloaded", timeout=65000)
    page.wait_for_function(
        "window.__scene?.mission() && !document.body.classList.contains('scene-loading')",
        timeout=65000,
    )

    def move(key, condition, timeout=30000):
        page.keyboard.down(key)
        try:
            page.wait_for_function(condition, timeout=timeout)
        finally:
            page.keyboard.up(key)

    page.locator("#missionBegin").click()
    move("w", "__scene.mission().player.x>-72.4", 12000)
    page.keyboard.press("e")
    page.wait_for_function("__scene.mission().phase==='carrying'")
    move("w", "__scene.mission().player.x>-44.01", 48000)

    # 记录真实渲染帧中的阶段变化，不注入任何任务状态。
    page.evaluate("""()=>{
      window.__merchantStageLog=[];
      let last=null;
      function sample(){
        const m=__scene.mission();
        const stage=m?.merchantPerformance?.stage;
        if(stage && stage!==last) {
          __merchantStageLog.push({stage,time:performance.now()});
          last=stage;
        }
        if(m?.phase==='delivered' && stage==='idle') return;
        requestAnimationFrame(sample);
      }
      sample();
    }""")
    page.keyboard.press("e")
    page.wait_for_function("__scene.mission().merchantPerformance.stage==='speaking'")
    assert "茶叶" in page.locator("#missionCaption").text_content()
    before = page.evaluate("__scene.mission().merchantPerformance")

    page.evaluate("document.querySelector('#missionScroll').click()")
    page.wait_for_function("__scene.mission().merchantPerformance.stage==='interrupted'", timeout=5000)
    interrupted = page.evaluate("__scene.mission().merchantPerformance")
    page.wait_for_timeout(450)
    paused = page.evaluate("__scene.mission().merchantPerformance")
    assert paused["stage"] == "interrupted"
    assert abs(paused["age"] - interrupted["age"]) < 1e-9

    page.locator("#missionScroll").click()
    page.wait_for_function("__scene.mission().phase==='delivered'", timeout=40000)
    final = page.evaluate("__scene.mission()")
    stages = page.evaluate("window.__merchantStageLog")
    names = [item["stage"] for item in stages]
    assert "watching" in names and "speaking" in names and "delivering" in names, names
    assert "interrupted" in names, names
    assert final["method"] == "self" and final["coins"] == 11 and final["teaStock"] == 1
    assert final["merchantPerformance"]["stage"] == "idle"
    assert final["counterDelivery"] is None
    page.screenshot(path=args.out / "merchant-delivered.png")
    browser.close()
    assert not errors, errors
    report = {
        "stages": stages, "beforeInterruption": before,
        "interrupted": interrupted, "paused": paused,
        "final": {"phase": final["phase"], "method": final["method"],
                  "coins": final["coins"], "teaStock": final["teaStock"]},
        "errors": errors,
    }
    (args.out / "merchant-performance-verification.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(report, ensure_ascii=False, indent=2))
