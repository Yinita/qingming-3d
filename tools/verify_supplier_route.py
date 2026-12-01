"""用真实键鼠路线验证第三货源、失败守卫和 v1 存档迁移。"""

import argparse
import json
import math
from pathlib import Path

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", default="http://127.0.0.1:8137/viewer/?mission")
parser.add_argument("--out", required=True, type=Path)
parser.add_argument("--chrome", default="/usr/bin/google-chrome")
args = parser.parse_args()
args.out.mkdir(parents=True, exist_ok=True)

SAVE = "qingming-bridge-mission-v2"
LEGACY = "qingming-bridge-mission-v1"
PICKUP = {"x": -71.0, "z": -41.422, "yaw": -math.pi / 2}


def mission(page):
    return page.evaluate("window.__scene.mission()")


def saved(page, key=SAVE):
    return page.evaluate("key => JSON.parse(localStorage.getItem(key))", key)


def transaction(state):
    return {key: state[key] for key in
        ("phase", "coins", "method", "teaStock", "supplierStock", "crateState", "log")}


def wait_ready(page):
    page.wait_for_function(
        "window.__scene?.mission() && !document.body.classList.contains('scene-loading')",
        timeout=65000,
    )
    page.wait_for_function(
        "__scene.models.length===__scene.L.objects.filter(o=>o.mesh).length",
        timeout=65000,
    )


def move(page, key, condition, timeout=30000):
    page.keyboard.down(key)
    try:
        page.wait_for_function(condition, timeout=timeout)
    except Exception:
        state = mission(page)
        print("move failed", key, condition, json.dumps({
            "phase": state["phase"], "player": state["player"], "view": state["view"],
            "walkable": state["walkable"], "collision": state["collision"],
            "waterDepth": state["waterDepth"], "wading": state["wading"],
            "activeElement": page.evaluate("document.activeElement?.id"),
        }, ensure_ascii=False), flush=True)
        page.screenshot(path=args.out / "move-failure.png")
        raise
    finally:
        page.keyboard.up(key)


def reach_supplier(page):
    begin = page.locator("#missionBegin")
    if begin.is_visible():
        begin.click()
        begin.wait_for(state="hidden")
    target = mission(page)["consignment"]["origin"]
    # 不搬箱时从南侧绕过桥头原箱，再回桥中线。
    move(page, "w", "__scene.mission().player.x>-72.4", timeout=12000)
    move(page, "a", "__scene.mission().player.z<-42.55")
    move(page, "w", "__scene.mission().player.x>-70.2")
    move(page, "d", "__scene.mission().player.z>=-41.422")
    move(page, "w", "__scene.mission().player.x>-46.4")
    if target["z"] > mission(page)["player"]["z"]:
        move(page, "d", f"__scene.mission().player.z>={target['z']}")
    else:
        move(page, "a", f"__scene.mission().player.z<={target['z']}")
    key = "w" if target["x"] > mission(page)["player"]["x"] else "s"
    move(page, key, "!document.querySelector('#missionSupplier').hidden")
    button = page.locator("#missionSupplier")
    assert button.is_visible(), mission(page)
    return button


def base_save(coins=6, supplier_stock=1):
    return {
        "phase": "waiting", "crate": PICKUP.copy(), "coins": coins,
        "method": None, "stock": 0, "supplierStock": supplier_stock,
        "started": True, "log": [],
    }


with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=args.chrome, headless=True,
        args=["--enable-gpu", "--use-angle=gl", "--ozone-platform=x11"],
    )
    errors = []
    report = {}

    def new_page(init=None):
        context = browser.new_context(viewport={"width": 1600, "height": 900})
        if init:
            context.add_init_script(init)
        page = context.new_page()
        page.on("pageerror", lambda error: (errors.append(str(error)), print("pageerror", error, flush=True)))
        page.on("console", lambda item: (errors.append(item.text), print("console error", item.text, flush=True))
            if item.type == "error" else None)
        page.goto(args.url, wait_until="domcontentloaded", timeout=65000)
        wait_ready(page)
        return context, page

    # 正常路线在资源加载完成后断网，验证规则通关不依赖推理或网络服务。
    context, page = new_page()
    initial = mission(page)
    assert initial["phase"] == "waiting" and initial["coins"] == 6
    assert not page.evaluate("__scene.scene.getObjectByName('Northern lane ceramic consignment').visible")
    page.locator("#missionBegin").click()
    closed_before = transaction(mission(page))
    page.evaluate("document.querySelector('#missionRoomTea').dispatchEvent(new Event('click'))")
    assert transaction(mission(page)) == closed_before
    assert page.locator("#missionRoomTea").is_hidden()
    report["closed_shop"] = True

    # 距离守卫在真正的起点调用，全部事务字段不得变化。
    distance_before = transaction(mission(page))
    page.evaluate("document.querySelector('#missionSupplier').dispatchEvent(new Event('click'))")
    assert transaction(mission(page)) == distance_before
    assert "走近东岸货栈" in page.locator("#missionSpeech").text_content()
    report["distance_rejected"] = True

    context.set_offline(True)
    reach_supplier(page)
    original_crate = mission(page)["crate"]
    page.evaluate("""()=>{
      const button=document.querySelector('#missionSupplier');
      button.dispatchEvent(new Event('click'));
      button.dispatchEvent(new Event('click'));
    }""")
    page.wait_for_function("__scene.mission().phase==='delivered'")
    delivered = mission(page)
    assert delivered["method"] == "supplier" and delivered["coins"] == 9
    assert delivered["merchantPerformance"]["stage"] == "idle"
    assert delivered["teaStock"] == .5 and delivered["supplierStock"] == 0
    assert delivered["crate"] == original_crate
    assert [entry["delta"] for entry in delivered["log"]] == [-2, 5]
    assert "半箱" in page.locator("#missionEconomy").text_content()
    page.locator("#missionJournal").click()
    supplier_route = page.locator("#questJournal .route").filter(has_text="对岸货栈")
    assert supplier_route.get_attribute("data-status") == "done"
    assert "半箱" in supplier_route.text_content() and "规划中" not in supplier_route.text_content()
    page.locator("#questJournal [data-close]").click()
    assert saved(page)["crate"] == PICKUP
    assert saved(page)["stock"] == .5 and saved(page)["supplierStock"] == 0
    page.screenshot(path=args.out / "supplier-delivered.png")

    page.locator("#missionScroll").click()
    assert mission(page)["view"] == "missionScroll"
    assert mission(page)["crate"] == original_crate
    page.screenshot(path=args.out / "supplier-scroll.png")
    page.locator("#missionScroll").click()
    page.locator("#missionUndo").click()
    undone = mission(page)
    assert undone["phase"] == "waiting" and undone["coins"] == 6
    assert undone["teaStock"] == 0 and undone["supplierStock"] == 1
    assert undone["crate"] == original_crate and undone["log"] == []
    assert not page.evaluate("__scene.scene.getObjectByName('Northern lane ceramic consignment').visible")
    report["undo"] = True

    # 撤销后仍在货栈，可重新结算；随后从 v2 刷新恢复。
    page.locator("#missionSupplier").click()
    page.wait_for_function("__scene.mission().phase==='delivered'")
    context.set_offline(False)
    page.reload(wait_until="domcontentloaded", timeout=65000)
    wait_ready(page)
    restored = mission(page)
    assert restored["method"] == "supplier" and restored["coins"] == 9
    assert restored["teaStock"] == .5 and restored["crate"] == original_crate
    report["supplier"] = {
        "coins": delivered["coins"], "stock": delivered["teaStock"],
        "supplierStock": delivered["supplierStock"], "crate_unchanged": True,
        "double_submit": True, "offline": True, "reload": True,
    }
    context.close()

    # 余额不足和缺货都可解释、可换路，且不产生账目。
    for name, fixture, label, message in [
        ("insufficient", base_save(coins=1), "铜钱不足", "铜钱不足"),
        ("sold_out", base_save(supplier_stock=0), "散茶已售罄", "售罄"),
    ]:
        context, page = new_page(
            f"localStorage.setItem('{SAVE}',JSON.stringify({json.dumps(fixture)}))")
        before = mission(page)
        button = reach_supplier(page)
        assert label in button.text_content() and button.is_enabled()
        button.click()
        after = mission(page)
        assert after["phase"] == before["phase"] == "waiting"
        assert transaction(after) == transaction(before)
        assert after["log"] == []
        assert message in page.locator("#missionSpeech").text_content()
        report[name] = True
        context.close()

    # 真实背箱动画期间绕过禁用按钮派发事件，规则层仍须拒绝；随后在水中放箱也拒绝。
    context, page = new_page()
    page.locator("#missionBegin").click()
    move(page, "w", "__scene.mission().player.x>-72.4", timeout=12000)
    page.keyboard.press("e")
    page.wait_for_function("__scene.mission().chestTransfer!==null")
    busy_before = mission(page)
    page.evaluate("document.querySelector('#missionSupplier').dispatchEvent(new Event('click'))")
    busy_after = mission(page)
    assert transaction(busy_after) == transaction(busy_before)
    assert busy_after["coins"] == 6 and busy_after["supplierStock"] == 1
    report["busy_rejected"] = True
    page.wait_for_function("__scene.mission().phase==='carrying'")
    move(page, "w", "__scene.mission().player.x>-70.2")
    move(page, "a", "__scene.mission().player.z<-44.20")
    move(page, "w", "__scene.mission().waterDepth>.18", timeout=12000)
    page.keyboard.press("e")
    page.wait_for_timeout(300)
    assert mission(page)["phase"] == "carrying"
    assert "放不稳" in page.locator("#missionSpeech").text_content()
    report["water_rejected"] = True
    context.close()

    # v1 交货存档在读取时迁移到 v2，并保留原路线和柜台箱位。
    legacy = {
        "phase": "delivered", "crate": {"x": -43.69, "z": -42.772, "yaw": 0},
        "coins": 11, "method": "self", "started": True,
    }
    context, page = new_page(
        f"localStorage.setItem('{LEGACY}',JSON.stringify({json.dumps(legacy)}))")
    migrated = mission(page)
    migrated_save = saved(page)
    assert migrated["phase"] == "delivered" and migrated["method"] == "self"
    assert migrated["coins"] == 11 and migrated["teaStock"] == 1
    assert migrated["supplierStock"] == 1 and migrated_save["method"] == "self"
    assert migrated_save["stock"] == 1 and migrated_save["log"] == []
    assert all(math.isclose(actual, expected, abs_tol=1e-9) for actual, expected in
        zip(migrated["crate"], [-43.59, .906, -42.772]))
    assert math.isclose(migrated_save["crate"]["x"], -43.59, abs_tol=1e-9)
    report["v1_migration"] = True
    context.close()

    browser.close()
    assert not errors, errors
    report["errors"] = errors
    (args.out / "supplier-verification.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(report, ensure_ascii=False, indent=2))
