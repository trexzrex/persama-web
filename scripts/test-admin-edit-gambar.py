import os
import subprocess
from urllib.parse import urljoin, urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright


# Run only against a disposable database and media store on loopback.
if os.environ.get("QA_DISPOSABLE_MEDIA") != "1":
    raise SystemExit("Set QA_DISPOSABLE_MEDIA=1 only for a disposable database and media store.")
BASE = f"http://127.0.0.1:{int(os.environ.get('QA_ADMIN_PORT', '3112'))}"
EMAIL = os.environ["QA_ADMIN_EMAIL"]
PASSWORD = os.environ["QA_ADMIN_PASSWORD"]
DIRECT = os.environ.get("QA_S3_DIRECT") == "1"


def media_response(response, path, method):
    return response.request.method == method and urlsplit(response.url).path == path


def open_admin(page, path):
    # Wait for Payload's authenticated client to initialize before the first tap.
    with page.expect_response(lambda r: urlsplit(r.url).path == "/api/users/me" and r.ok, timeout=90_000):
        page.goto(f"{BASE}{path}", wait_until="domcontentloaded", timeout=90_000)


def create_media(context, page, filename, png):
    if DIRECT:
        open_admin(page, "/admin/collections/media/create")
        page.locator('input[type="file"]').set_input_files({
            "name": filename, "mimeType": "image/png", "buffer": png,
        })
        page.locator('#field-teksAlternatif').fill("Gambar uji potong")
        with page.expect_response(lambda r: media_response(r, "/api/media", "POST"), timeout=30_000) as created:
            with page.expect_response(lambda r: r.request.method == "PUT" and "X-Amz-Signature=" in r.url) as stored:
                page.get_by_role("button", name="Simpan", exact=True).click()
            assert stored.value.ok, stored.value.status
        response = created.value
    else:
        response = context.request.post(f"{BASE}/api/media", multipart={
            "_payload": '{"teksAlternatif":"Gambar uji potong"}',
            "file": {"name": filename, "mimeType": "image/png", "buffer": png},
        })
    assert response.ok, (response.status, response.text())
    return response.json()["doc"]


def read_png(context, asset, dimensions):
    image = context.request.get(urljoin(BASE, asset["url"]))
    assert image.ok, (image.status, asset["url"])
    data = image.body()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    size = (int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big"))
    assert size == dimensions, (asset["url"], size, dimensions)
    return data


def show_editor(page, touch):
    edit = page.get_by_role("button", name="Edit Gambar", exact=True)
    expect(edit).to_be_visible()
    if touch:
        assert edit.bounding_box()["height"] >= 44
        edit.tap()
    else:
        edit.click()

    editor = page.locator(".edit-upload")
    apply = editor.get_by_role("button", name="Terapkan Perubahan")
    expect(apply).to_be_enabled(timeout=15_000)
    page.wait_for_function("""() => {
        const rect = document.querySelector('.edit-upload__save')?.getBoundingClientRect();
        return rect && rect.left >= 0 && rect.right <= innerWidth;
    }""")
    assert editor.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), "Editor overflows"
    if touch:
        for control in [edit, apply, *editor.locator('input[type="number"]').all()]:
            box = control.bounding_box()
            assert box["width"] >= 44 and box["height"] >= 44
    return editor, apply


def save_edits(context, page, media_id, editor, apply, touch):
    (apply.tap if touch else apply.click)()
    expect(editor).to_be_hidden()
    path = f"/api/media/{media_id}"
    with page.expect_response(lambda r: media_response(r, path, "PATCH"), timeout=30_000) as update:
        save = page.get_by_role("button", name="Simpan", exact=True)
        (save.tap if touch else save.click)()
    assert update.value.ok, (update.value.status, update.value.text())
    open_admin(page, f"/admin/collections/media/{media_id}")
    result = context.request.get(f"{BASE}{path}?depth=0")
    assert result.ok, result.status
    return result.json()


# Patterned pixels make a same-size but stale thumbnail detectable.
png = subprocess.check_output([
    "node", "-e",
    """const pattern = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="800">
      <rect width="1000" height="800" fill="#18644e"/>
      <circle cx="770" cy="620" r="200" fill="#ffbc48"/>
    </svg>`;
    require('sharp')(Buffer.from(pattern)).png().toBuffer().then(bytes => process.stdout.write(bytes));
    """,
])

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get("QA_CHROMIUM"))
    for width in (1440, 320, 390):
        touch = width < 600
        context = browser.new_context(
            viewport={"width": width, "height": 750},
            is_mobile=touch, has_touch=touch,
        )
        login = context.request.post(f"{BASE}/api/users/login", data={"email": EMAIL, "password": PASSWORD})
        assert login.ok, (login.status, login.text())
        page = context.new_page()
        filename = f"edit-gambar-fixture-{uuid4().hex}.png"
        original = create_media(context, page, filename, png)
        media_id = original["id"]
        try:
            original_thumbnail = original["sizes"]["thumbnail"]
            original_thumbnail_bytes = read_png(context, original_thumbnail, (480, 480))
            open_admin(page, f"/admin/collections/media/{media_id}")
            preview = page.locator(".file-details__thumbnail img")
            expect(preview).to_have_js_property("naturalWidth", 1000)
            initial_preview = preview.get_attribute("src")
            editor, apply = show_editor(page, touch)
            controls = editor.locator('input[type="number"]')
            expect(controls.first).to_have_value("1000")
            controls.nth(0).fill("800")
            controls.nth(1).fill("600")
            # Offset the crop so using the pre-edit file on the next save changes pixels.
            selection = editor.locator(".ReactCrop__crop-selection")
            before = selection.bounding_box()
            selection.press("Shift+ArrowRight")
            selection.press("Shift+ArrowDown")
            after = selection.bounding_box()
            assert after["x"] > before["x"] and after["y"] > before["y"]
            controls.nth(2).fill("35")
            controls.nth(3).fill("40")
            result = save_edits(context, page, media_id, editor, apply, touch)
            expect(page.get_by_text("800x600", exact=False)).to_be_visible()
            expect(preview).to_have_js_property("naturalWidth", 800)
            assert preview.get_attribute("src") != initial_preview, "Preview URL was not refreshed after saving"
            assert result["id"] == media_id and result["filename"] == original["filename"]
            assert urlsplit(result["url"]).path == urlsplit(original["url"]).path
            assert (result["width"], result["height"]) == (800, 600), result
            assert (result["focalX"], result["focalY"]) == (35, 40), result
            cropped_bytes = read_png(context, result, (800, 600))
            updated_thumbnail = result["sizes"]["thumbnail"]
            assert urlsplit(updated_thumbnail["url"]).path == urlsplit(original_thumbnail["url"]).path
            assert read_png(context, updated_thumbnail, (480, 480)) != original_thumbnail_bytes, "Stale thumbnail"

            editor, apply = show_editor(page, touch)
            controls = editor.locator('input[type="number"]')
            expect(controls.nth(0)).to_have_value("800")
            expect(controls.nth(1)).to_have_value("600")
            controls.nth(2).fill("60")
            controls.nth(3).fill("55")
            result = save_edits(context, page, media_id, editor, apply, touch)
            assert (result["focalX"], result["focalY"]) == (60, 55), result
            assert read_png(context, result, (800, 600)) == cropped_bytes, "Second save changed crop pixels"
            expect(preview).to_have_js_property("naturalWidth", 800)
            print(f"{width}px ({'direct S3' if DIRECT else 'multipart'}): both image edits persisted", flush=True)
        finally:
            page.close()
            cleanup = context.request.delete(f"{BASE}/api/media/{media_id}")
            context.close()
            assert cleanup.ok, cleanup.status
    browser.close()
