"""Optional browser release check. Run after npm run build. See docs/verification.md."""
import gzip
import os
from urllib.request import Request, urlopen
from pathlib import Path
from subprocess import PIPE, Popen
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def exercise(browser, url):
    errors = []

    def session(role, width):
        page = browser.new_page(viewport={"width": width, "height": 860},
                                has_touch=width < 500)
        page.set_default_timeout(15000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: errors.append(r.url)
                if r.url.startswith("http") and not r.url.startswith(url + "/") else None)
        page.goto(url)
        page.get_by_label("Demo role").select_option(role)
        return page

    # The local server must keep dynamic state fresh, even while caching Vite assets.
    with urlopen(url + "/") as response:
        assert response.headers["Cache-Control"] == "no-store"
    for asset in sorted((ROOT / "dist/assets").glob("*.js")):
        path = url + "/assets/" + asset.name
        with urlopen(Request(path, headers={"Accept-Encoding": "gzip"})) as response:
            assert response.headers["Content-Encoding"] == "gzip"
            assert response.headers["Vary"] == "Accept-Encoding"
            assert "immutable" in response.headers["Cache-Control"]
            assert gzip.decompress(response.read()) == asset.read_bytes()
        with urlopen(Request(path, headers={"Accept-Encoding": "gzip;q=0"})) as response:
            assert response.headers.get("Content-Encoding") is None
            assert response.read() == asset.read_bytes()
    print("Static compression, identity fallback and cache headers passed")

    volunteer = session("1", 375)
    yamuna = session("2", 1280)
    coordinator = session("4", 1024)
    ridge = session("3", 320)
    check = session("5", 800)
    expect(check.get_by_text("All checks passed", exact=False)).to_be_visible()
    expect(check.locator("em.Allow")).to_have_count(1)
    expect(check.locator("em.Deny")).to_have_count(3)
    expect(yamuna.get_by_text("Allow", exact=True)).to_be_visible()
    expect(yamuna.get_by_text("Deny", exact=True)).to_be_visible()
    print("Cedar diagnostic and operator comparison passed")

    start = volunteer.get_by_role("combobox", name="Starting point")
    start.fill("bogus")
    start.press("Escape")
    expect(start).to_be_focused()
    expect(start).to_have_value("Delhi Gate")
    start.press("ArrowDown")
    expect(start).to_have_attribute("aria-expanded", "true")
    start.fill("dWa")
    volunteer.get_by_role("option", name="Dwarka").tap()
    expect(volunteer.locator(".detail h2")).to_contain_text("amaltas", ignore_case=True)
    expect(volunteer.locator(".walk")).to_contain_text("1.12 km · 17 min")
    expect(volunteer.locator(".option")).to_have_count(12)
    start.fill("nare")
    start.press("Enter")
    expect(volunteer.locator(".detail h2")).to_contain_text("kesar", ignore_case=True)
    expect(start).to_be_focused()
    start.press("Tab")
    group = volunteer.get_by_label("Group size")
    expect(group).to_be_focused()
    group.fill("0")
    expect(group).to_have_attribute("aria-invalid", "true")
    expect(volunteer.locator(".detail button")).to_have_count(0)
    group.fill("4")
    volunteer.get_by_text("Skip map to shelter details").press("Enter")
    expect(volunteer.locator("#selected-shelter")).to_be_focused()
    canvas = volunteer.locator(".canvas")
    canvas.tap(position={"x": 100, "y": 220})
    expect(start).to_have_value("Pin near Narela")
    button(volunteer, "All Delhi").tap()
    canvas.tap(position={"x": 20, "y": 145})
    expect(volunteer.locator(".pinNotice")).to_be_visible()
    expect(start).to_have_value("Pin near Narela")
    start.fill("delhi gate")
    start.press("Enter")
    expect(volunteer.locator(".pinNotice")).to_have_count(0)
    expect(volunteer.locator(".detail h2")).to_contain_text("yamuna", ignore_case=True)
    print("Location search, tap, walking estimate, reranking and boundary passed")

    button(volunteer, "All Delhi").tap()
    button(volunteer, "Zoom to 6 shelters").tap()
    expect(volunteer.locator(".marker")).to_have_count(12)
    for site in ("ridge", "neem", "lotus", "peepal", "gulmohar", "yamuna"):
        button(volunteer, "Inspect " + site).tap()
        expect(volunteer.locator(".detail h2")).to_contain_text(site, ignore_case=True)
    def reading(label, value):
        metric = coordinator.locator(".readings > div").filter(has_text=label)
        expect(metric.locator("strong")).to_have_text(value)

    heat = coordinator.locator(".heatGrid")
    chart = coordinator.locator(".chartKeys")
    reading("Verified free", "62")
    reading("Unverified", "2")
    expect(heat.locator("a")).to_have_count(12)
    heat.locator('a[href="#report-peepal"]').click()
    expect(coordinator.locator("#report-peepal")).to_be_focused()
    volunteer.get_by_label("Family accommodation").check()
    for count in (1, 2):
        volunteer.get_by_text("Request stay at Yamuna").click()
        expect(button(yamuna, "Approve")).to_have_count(count)
    reading("Pending", "2")
    button(yamuna, "Approve").first.press("Enter")
    expect(button(yamuna, "Approve")).to_have_count(1)
    button(yamuna, "Approve").click()
    expect(button(yamuna, "Verify 1 free")).to_be_visible()
    for page in (volunteer, coordinator):
        for state in ("Held", "Conflict"):
            expect(page.locator(f'#requests em[data-status="{state}"]')).to_have_count(1)
    print("Six pins, two families, one hold, one conflict and one free place passed")

    reading("Unfulfilled", "1")
    reading("Verified free", "58")
    reading("Occupancy", "0%")
    expect(heat.locator('[data-heat="limited"]')).to_contain_text("yamuna", ignore_case=True)
    expect(chart).to_contain_text("8 requested")
    expect(chart).to_contain_text("4 allocated")
    coordinator.locator(".alertList a").filter(has_text="Conflict").click()
    expect(coordinator.locator('.request:focus em')).to_have_text("Conflict")
    button(volunteer, "Request Ridge for 4").click()
    expect(button(ridge, "Verify 8 free")).to_be_visible()
    button(ridge, "Approve").click()
    button(ridge, "Check in").click()
    expect(ridge.get_by_text("Checked in", exact=True)).to_be_visible()
    reading("Unfulfilled", "0")
    reading("Occupancy", "5%")
    button(coordinator, "Hourly").click()
    expect(chart).to_contain_text("8 requested")
    expect(chart).to_contain_text("8 allocated")
    for _ in range(2):
        button(coordinator, "+5 min").click()
    reading("Expiring holds", "1")
    coordinator.locator('.alertList [data-level="Urgent"]').click()
    expect(coordinator.locator('.request:focus em')).to_have_text("Held")
    button(coordinator, "+5 min").click()
    reading("Expiring holds", "0")
    print("Coordinator metrics, heatmap, alerts and linked follow-up trends passed")
    expect(button(yamuna, "Verify 5 free")).to_be_visible()
    expect(volunteer.get_by_text("Expired", exact=True)).to_be_visible()
    ridge.reload()
    expect(button(ridge, "Verify 4 free")).to_be_visible()
    button(ridge, "Check out").click()
    expect(button(ridge, "Verify 8 free")).to_be_visible()
    print("Separate approval, expiry, reload, check-in and checkout passed")

    button(coordinator, "Simulation Lab").click()
    expect(chart).to_be_hidden()
    expect(coordinator).to_have_title("WarmLink · Simulation Lab")
    coordinator.get_by_text("Skip to simulator", exact=True).press("Enter")
    expect(coordinator.locator("#simulator")).to_be_focused()
    button(coordinator, "Run race").click()
    expect(coordinator.get_by_text("1 / 1 round passed")).to_be_visible()
    button(coordinator, "Replay winning approval").click()
    expect(coordinator.get_by_text("Original receipt reused", exact=False)).to_be_visible()
    button(coordinator, "Overview").click()
    expect(coordinator.locator('#requests em[data-status="Checked out"]')).to_have_count(1)
    expect(chart).to_contain_text("8 requested")
    expect(chart).to_contain_text("8 allocated")
    coordinator.once("dialog", lambda dialog: dialog.accept())
    button(coordinator, "Reset demo").click()
    expect(volunteer.get_by_text("No requests yet.")).to_be_visible()
    expect(coordinator.locator(".noHistory")).to_be_visible()
    volunteer.reload()
    volunteer.get_by_label("Family accommodation").check()
    capacity = yamuna.get_by_label("Operating capacity")
    expect(button(yamuna, "Verify 5 free")).to_be_visible()
    capacity.fill("3")
    button(yamuna, "Save capacity").click()
    expect(button(yamuna, "Verify 3 free")).to_be_visible()
    expect(volunteer.locator(".detail h2")).to_contain_text("ridge", ignore_case=True)
    capacity.fill("5")
    button(yamuna, "Save capacity").click()
    expect(volunteer.locator(".detail h2")).to_contain_text("yamuna", ignore_case=True)
    button(volunteer, "Request stay at Yamuna").click()
    button(yamuna, "Approve").click()
    button(yamuna, "Extend 15 min").click()
    expect(yamuna.locator(".request")).to_contain_text("Extended once")
    expect(button(yamuna, "Extend 15 min")).to_have_count(0)
    capacity.fill("3")
    expect(button(yamuna, "Save capacity")).to_be_disabled()
    capacity.fill("4")
    close = yamuna.get_by_label("Temporarily close shelter")
    close.check()
    button(yamuna, "Close shelter").click()
    expect(volunteer.locator(".detail")).to_contain_text("Temporarily closed")
    expect(heat.locator('[data-heat="closed"]')).to_contain_text("yamuna", ignore_case=True)
    expect(coordinator.locator(".networkTotals")).to_contain_text("1 shelter closed")
    button(yamuna, "Check in").click()
    button(yamuna, "Check out").click()
    expect(yamuna.locator(".available")).to_contain_text("0 of 5")
    close.uncheck()
    button(yamuna, "Reopen shelter").click()
    expect(button(yamuna, "Verify 4 free")).to_be_visible()
    expect(yamuna.locator(".events")).to_contain_text("Reopened")
    expect(ridge.locator(".events")).not_to_contain_text("Reopened")
    print("Capacity, extension, temporary closure, checkout and reopening passed")
    if errors:
        raise RuntimeError(errors)
    print("Isolated replay, reset and local-only page requests passed")


def main():
    if not (ROOT / "dist/index.html").is_file():
        raise SystemExit("Build first with npm run build")
    expect.set_options(timeout=15000)
    with TemporaryDirectory() as tmp, Popen(
        ["node", "server.ts", "--temporary"], cwd=ROOT, text=True,
        env={**os.environ, "TMPDIR": tmp, "PORT": "0"}, stdout=PIPE,
    ) as server:
        try:
            # Never run the reset check against a user-managed server.
            prefix = "WarmLink at http://127.0.0.1:"
            line = next((line for line in server.stdout if line.startswith(prefix)), "")
            if not line:
                raise RuntimeError("Temporary WarmLink server failed to start")
            port = int(line.removeprefix(prefix))
            if port <= 0:
                raise RuntimeError("Expected a dynamically assigned port")
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(
                    executable_path=os.environ.get("CHROMIUM_PATH")
                )
                print("Chromium", browser.version)
                try:
                    exercise(browser, f"http://127.0.0.1:{port}")
                finally:
                    browser.close()
        finally:
            if server.poll() is None:
                server.terminate()


if __name__ == "__main__":
    main()
