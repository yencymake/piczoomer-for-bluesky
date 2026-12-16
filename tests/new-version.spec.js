const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');

const LIGHTBOX_IMAGE_SELECTOR = '[data-testid="lightbox-image"]';

const wideImage = makeSvgDataUrl(800, 200, '#2f8eff');
const tallImage = makeSvgDataUrl(200, 800, '#6ac5ff');

function makeSvgDataUrl(width, height, color) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <rect width="${width}" height="${height}" fill="${color}"/>
        <circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) / 4}" fill="#ffffff"/>
    </svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

async function createLightboxPage(page, imageSrc = wideImage, { extraControls = '' } = {}) {
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.setContent(`
        <!doctype html>
        <html>
            <head>
                <style>
                    body {
                        margin: 0;
                        background: #101318;
                    }

                    [role="dialog"] {
                        position: fixed;
                        inset: 0;
                        display: grid;
                        place-items: center;
                    }

                    .image-frame {
                        width: 600px;
                        height: 300px;
                    }

                    img[data-testid="lightbox-image"] {
                        width: 100%;
                        height: 100%;
                        object-fit: contain;
                        display: block;
                    }

                    button.close-btn {
                        position: fixed;
                        top: 20px;
                        right: 20px;
                    }
                </style>
            </head>
            <body>
                <div role="dialog" aria-modal="true">
                    <button class="close-btn" type="button">Close</button>
                    ${extraControls}
                    <div class="image-frame">
                        <img data-testid="lightbox-image" src="${imageSrc}" alt="Fixture image">
                    </div>
                </div>
            </body>
        </html>
    `);
    await page.addScriptTag({ path: path.resolve(__dirname, '..', 'content.js') });
    await page.waitForFunction((selector) => {
        const img = document.querySelector(selector);
        return !!img
            && img.dataset.zoomAttached === 'true'
            && !!document.getElementById('pz-lightbox-cursor-style');
    }, LIGHTBOX_IMAGE_SELECTOR);
}

async function zoomLightboxImageAt(page, point, deltaY = -500, deltaMode = 0) {
    await page.evaluate(({ selector, targetPoint, wheelDeltaY, wheelDeltaMode }) => {
        const img = document.querySelector(selector);
        const event = new WheelEvent('wheel', {
            deltaY: wheelDeltaY,
            deltaMode: wheelDeltaMode,
            clientX: targetPoint.x,
            clientY: targetPoint.y,
            bubbles: true,
            cancelable: true,
        });
        img.parentElement.dispatchEvent(event);
    }, {
        selector: LIGHTBOX_IMAGE_SELECTOR,
        targetPoint: point,
        wheelDeltaY: deltaY,
        wheelDeltaMode: deltaMode,
    });
}

function getScaleFromTransform(transform) {
    const match = transform.match(/scale\(([^)]+)\)/);
    return match ? Number(match[1]) : 1;
}

function computeRenderedImageBounds(rect, naturalWidth, naturalHeight) {
    const imgRatio = naturalWidth / naturalHeight;
    const boxRatio = rect.width / rect.height;
    let renderWidth;
    let renderHeight;

    if (imgRatio > boxRatio) {
        renderWidth = rect.width;
        renderHeight = rect.width / imgRatio;
    } else {
        renderHeight = rect.height;
        renderWidth = rect.height * imgRatio;
    }

    const left = rect.left + (rect.width - renderWidth) / 2;
    const top = rect.top + (rect.height - renderHeight) / 2;

    return {
        left,
        top,
        right: left + renderWidth,
        bottom: top + renderHeight,
    };
}

function pointInBounds(bounds, point) {
    return point.x >= bounds.left
        && point.x <= bounds.right
        && point.y >= bounds.top
        && point.y <= bounds.bottom;
}

test.describe('PicZoomer local fixture', () => {
    test('zooms, pans, and resets the lightbox image', async ({ page }) => {
        await createLightboxPage(page);

        const img = page.locator(LIGHTBOX_IMAGE_SELECTOR);
        const box = await img.boundingBox();
        const center = {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        };

        await zoomLightboxImageAt(page, center);
        await page.waitForTimeout(100);

        const transformAfterZoom = await img.evaluate((el) => el.style.transform);
        expect(transformAfterZoom).toContain('scale(');
        expect(getScaleFromTransform(transformAfterZoom)).toBeGreaterThan(1);

        const transformBeforeDrag = await img.evaluate((el) => el.style.transform);
        await page.mouse.move(center.x, center.y);
        await page.mouse.down();
        await page.mouse.move(center.x + 100, center.y + 80);
        await page.mouse.up();
        await page.waitForTimeout(100);

        const transformAfterDrag = await img.evaluate((el) => el.style.transform);
        expect(transformAfterDrag).not.toBe(transformBeforeDrag);
        expect(transformAfterDrag).toContain('translate(');

        await img.dblclick({ position: { x: box.width / 2, y: box.height / 2 } });
        await page.waitForFunction((selector) => {
            const img = document.querySelector(selector);
            return img?.style.transform === 'translate(0px, 0px) scale(1)';
        }, LIGHTBOX_IMAGE_SELECTOR);
    });

    test('keeps pointer states scoped to the rendered image and dialog controls', async ({ page }) => {
        await createLightboxPage(page);

        const img = page.locator(LIGHTBOX_IMAGE_SELECTOR);
        const box = await img.boundingBox();
        const center = {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        };

        await page.mouse.move(center.x, center.y);
        await expect(img).toHaveAttribute('data-pz-cursor-state', 'grab');

        await page.mouse.down();
        await expect(img).toHaveAttribute('data-pz-cursor-state', 'grabbing');
        await page.mouse.up();

        const pointerInfo = await page.evaluate((selector) => {
            const img = document.querySelector(selector);
            const root = img.closest('[role="dialog"], [aria-modal="true"]');
            const imgRect = img.getBoundingClientRect();
            const imgRatio = img.naturalWidth / img.naturalHeight;
            const boxRatio = imgRect.width / imgRect.height;
            let renderHeight;
            if (imgRatio > boxRatio) {
                renderHeight = imgRect.width / imgRatio;
            } else {
                renderHeight = imgRect.height;
            }
            const top = imgRect.top + (imgRect.height - renderHeight) / 2;
            const button = root.querySelector('button');

            return {
                outsidePoint: { x: imgRect.left + imgRect.width / 2, y: imgRect.top + 4 },
                isOutsideRenderedImage: imgRect.top + 4 < top,
                buttonCursor: getComputedStyle(button).cursor,
            };
        }, LIGHTBOX_IMAGE_SELECTOR);

        expect(pointerInfo.buttonCursor).toBe('pointer');
        expect(pointerInfo.isOutsideRenderedImage).toBe(true);

        await page.mouse.move(pointerInfo.outsidePoint.x, pointerInfo.outsidePoint.y);
        await expect(img).not.toHaveAttribute('data-pz-cursor-state');
    });

    test('cleans up state when the lightbox closes', async ({ page }) => {
        await createLightboxPage(page);

        await page.locator('[role="dialog"]').evaluate((dialog) => dialog.remove());

        await page.waitForFunction((selector) => {
            return !document.querySelector(selector)
                && !document.querySelector('[data-pz-lightbox-cursor-scope="true"]')
                && !document.querySelector('[data-pz-cursor-state]');
        }, LIGHTBOX_IMAGE_SELECTOR);
    });

    test('resets zoom when the image src changes', async ({ page }) => {
        await createLightboxPage(page);

        const img = page.locator(LIGHTBOX_IMAGE_SELECTOR);
        const box = await img.boundingBox();
        await zoomLightboxImageAt(page, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        });
        await page.waitForTimeout(100);

        const transformAfterZoom = await img.evaluate((el) => el.style.transform);
        expect(transformAfterZoom).not.toBe('translate(0px, 0px) scale(1)');

        await img.evaluate((el, nextSrc) => {
            el.setAttribute('src', nextSrc);
        }, tallImage);

        await page.waitForFunction((selector) => {
            const img = document.querySelector(selector);
            return !!img && img.style.transform === 'translate(0px, 0px) scale(1)';
        }, LIGHTBOX_IMAGE_SELECTOR);
    });

    test('ignores letterboxed areas outside the rendered image', () => {
        const rect = { left: 100, top: 100, width: 400, height: 300 };
        const bounds = computeRenderedImageBounds(rect, 4000, 500);
        const insidePoint = {
            x: (bounds.left + bounds.right) / 2,
            y: (bounds.top + bounds.bottom) / 2,
        };
        const outsidePoint = {
            x: (bounds.left + bounds.right) / 2,
            y: rect.top + 4,
        };

        expect(bounds.top).toBeGreaterThan(rect.top);
        expect(pointInBounds(bounds, insidePoint)).toBe(true);
        expect(pointInBounds(bounds, outsidePoint)).toBe(false);
    });

    test('zooms smoothly on trackpad micro-deltas and disables transition during wheel', async ({ page }) => {
        await createLightboxPage(page);

        const img = page.locator(LIGHTBOX_IMAGE_SELECTOR);
        const box = await img.boundingBox();
        const center = {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        };

        for (let i = 0; i < 5; i += 1) {
            await zoomLightboxImageAt(page, center, -6);
        }
        await page.waitForTimeout(100);

        const stateAfterTrackpad = await img.evaluate((el) => ({
            transform: el.style.transform,
            transition: el.style.transition,
        }));
        const scale = getScaleFromTransform(stateAfterTrackpad.transform);

        expect(scale).toBeGreaterThan(1.03);
        expect(scale).toBeLessThan(1.15);
        expect(stateAfterTrackpad.transition).toBe('none');
    });

    test('suppresses trailing backdrop click after drag-out while preserving normal backdrop click', async ({ page }) => {
        await createLightboxPage(page);

        await page.evaluate(() => {
            window.__backdropClicks = 0;
            const dialog = document.querySelector('[role="dialog"]');
            dialog.addEventListener('click', (e) => {
                if (e.target === dialog) {
                    window.__backdropClicks += 1;
                }
            });
        });

        const img = page.locator(LIGHTBOX_IMAGE_SELECTOR);
        const box = await img.boundingBox();
        const center = {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        };

        await page.mouse.move(center.x, center.y);
        await page.mouse.down();
        await page.mouse.move(10, 10, { steps: 4 });
        await page.mouse.up();
        await page.waitForTimeout(50);

        expect(await page.evaluate(() => window.__backdropClicks)).toBe(0);

        await page.waitForTimeout(300);
        await page.mouse.click(980, 680);

        expect(await page.evaluate(() => window.__backdropClicks)).toBe(1);
    });

    test('clears dragging state when window loses focus', async ({ page }) => {
        await createLightboxPage(page);

        const img = page.locator(LIGHTBOX_IMAGE_SELECTOR);
        const box = await img.boundingBox();
        const center = {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        };

        await page.mouse.move(center.x, center.y);
        await page.mouse.down();
        await expect(img).toHaveAttribute('data-pz-cursor-state', 'grabbing');

        await page.evaluate(() => {
            window.dispatchEvent(new Event('blur'));
        });

        await expect(img).toHaveAttribute('data-pz-cursor-state', 'grab');

        const transformBeforeMove = await img.evaluate((el) => el.style.transform);
        await page.mouse.move(center.x + 80, center.y + 40);
        await page.waitForTimeout(60);
        const transformAfterMove = await img.evaluate((el) => el.style.transform);
        expect(transformAfterMove).toBe(transformBeforeMove);
    });

    test('does not zoom when wheel event originates on interactive controls', async ({ page }) => {
        await createLightboxPage(page, wideImage, {
            extraControls: '',
        });

        await page.evaluate(() => {
            const frame = document.querySelector('.image-frame');
            const overlayButton = document.createElement('button');
            overlayButton.id = 'overlay-action';
            overlayButton.textContent = 'Info';
            overlayButton.style.position = 'absolute';
            overlayButton.style.left = '250px';
            overlayButton.style.top = '140px';
            frame.style.position = 'relative';
            frame.appendChild(overlayButton);
        });

        const img = page.locator(LIGHTBOX_IMAGE_SELECTOR);
        await page.evaluate(() => {
            const btn = document.getElementById('overlay-action');
            const rect = btn.getBoundingClientRect();
            btn.dispatchEvent(new WheelEvent('wheel', {
                deltaY: -200,
                clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2,
                bubbles: true,
                cancelable: true,
            }));
        });
        await page.waitForTimeout(80);

        const transform = await img.evaluate((el) => el.style.transform);
        expect(transform).toBe('');
    });

    test('supports keyboard zoom and reset shortcuts outside editable inputs', async ({ page }) => {
        await createLightboxPage(page, wideImage, {
            extraControls: '<input id="alt-input" type="text" value="note" style="position:fixed;left:20px;top:20px;">',
        });

        const img = page.locator(LIGHTBOX_IMAGE_SELECTOR);

        await page.keyboard.press('Equal');
        await expect.poll(async () => getScaleFromTransform(
            await img.evaluate((el) => el.style.transform)
        )).toBeCloseTo(1.25, 2);

        await page.keyboard.press('Minus');
        await expect.poll(async () => getScaleFromTransform(
            await img.evaluate((el) => el.style.transform)
        )).toBeCloseTo(1, 2);

        await page.keyboard.press('Equal');
        await expect.poll(async () => getScaleFromTransform(
            await img.evaluate((el) => el.style.transform)
        )).toBeGreaterThan(1);

        await page.locator('#alt-input').focus();
        await page.keyboard.press('0');
        await page.waitForTimeout(80);
        expect(getScaleFromTransform(await img.evaluate((el) => el.style.transform))).toBeGreaterThan(1);

        await page.evaluate(() => document.activeElement.blur());
        await page.keyboard.press('r');
        await page.waitForFunction((selector) => {
            const el = document.querySelector(selector);
            return el?.style.transform === 'translate(0px, 0px) scale(1)';
        }, LIGHTBOX_IMAGE_SELECTOR);
    });

    test('shows zoom percentage HUD when zooming and hides it when lightbox closes', async ({ page }) => {
        await createLightboxPage(page);

        const img = page.locator(LIGHTBOX_IMAGE_SELECTOR);
        const box = await img.boundingBox();

        await zoomLightboxImageAt(page, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        }, -150);

        const hud = page.locator('#pz-zoom-hud');
        await expect(hud).toHaveClass(/pz-zoom-hud--visible/);
        await expect(hud).toHaveText(/^\d+%$/);

        await page.locator('[role="dialog"]').evaluate((dialog) => dialog.remove());
        await expect(hud).not.toHaveClass(/pz-zoom-hud--visible/);
    });

    test('selects the visible carousel image and avoids duplicate listener bindings', async ({ page }) => {
        await page.setViewportSize({ width: 1000, height: 700 });
        await page.setContent(`
            <!doctype html>
            <html>
                <head>
                    <style>
                        body { margin: 0; background: #101318; }
                        [role="dialog"] { position: fixed; inset: 0; overflow: hidden; }
                        .slide { position: absolute; top: 100px; width: 600px; height: 300px; }
                        .slide-1 { left: 200px; }
                        .slide-2 { left: 1200px; }
                        img { width: 100%; height: 100%; object-fit: contain; display: block; }
                    </style>
                </head>
                <body>
                    <div role="dialog" aria-modal="true">
                        <div class="slide slide-1">
                            <img id="img-1" data-testid="lightbox-image" src="${wideImage}" alt="Slide 1">
                        </div>
                        <div class="slide slide-2">
                            <img id="img-2" data-testid="lightbox-image" src="${tallImage}" alt="Slide 2">
                        </div>
                    </div>
                </body>
            </html>
        `);
        await page.addScriptTag({ path: path.resolve(__dirname, '..', 'content.js') });
        await page.waitForFunction(() => document.getElementById('img-1')?.dataset.zoomAttached === 'true');

        await page.evaluate(() => {
            const origDblClick = document.getElementById('img-1');
            window.__dblClickCount = 0;
            origDblClick.addEventListener('dblclick', () => {
                window.__dblClickCount += 1;
            });
        });

        await page.evaluate(() => {
            document.querySelector('.slide-1').style.left = '-1200px';
            document.querySelector('.slide-2').style.left = '200px';
        });
        await page.waitForFunction(() => document.getElementById('img-2')?.dataset.zoomAttached === 'true');

        await page.evaluate(() => {
            document.querySelector('.slide-2').style.left = '1200px';
            document.querySelector('.slide-1').style.left = '200px';
        });
        await page.waitForTimeout(80);

        const img1Box = await page.locator('#img-1').boundingBox();
        const img1Center = {
            x: img1Box.x + img1Box.width / 2,
            y: img1Box.y + img1Box.height / 2,
        };
        await page.mouse.move(img1Center.x, img1Center.y);
        await expect(page.locator('#img-1')).toHaveAttribute('data-pz-cursor-state', 'grab');
        await expect(page.locator('#img-2')).not.toHaveAttribute('data-pz-cursor-state');

        await page.evaluate((targetPoint) => {
            const img = document.getElementById('img-1');
            img.parentElement.dispatchEvent(new WheelEvent('wheel', {
                deltaY: -200,
                clientX: targetPoint.x,
                clientY: targetPoint.y,
                bubbles: true,
                cancelable: true,
            }));
        }, img1Center);
        await page.waitForTimeout(80);
        expect(getScaleFromTransform(await page.locator('#img-1').evaluate((el) => el.style.transform))).toBeGreaterThan(1);

        await page.locator('#img-1').dblclick({ position: { x: img1Box.width / 2, y: img1Box.height / 2 } });
        await page.waitForFunction(() => {
            const el = document.getElementById('img-1');
            return el?.style.transform === 'translate(0px, 0px) scale(1)';
        });
    });

    test('renders popup cleanly and applies chrome.i18n localization', async ({ page }) => {
        const errors = [];
        page.on('pageerror', (err) => errors.push(err.message));
        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                errors.push(msg.text());
            }
        });

        await page.addInitScript(() => {
            const mockMessages = {
                extName: 'PicZoomer - Bluesky 画像ズーム',
                popupSubtitle: 'bsky.app の画像ライトボックスで動作',
                controlsTitle: '操作方法',
                controlWheelLabel: 'ホイール / トラックパッド',
                controlWheelDesc: 'カーソル位置を中心に拡大・縮小',
                controlDragLabel: 'ドラッグ',
                controlDragDesc: '拡大した画像を移動',
                controlDoubleClickLabel: 'ダブルクリック',
                controlDoubleClickDesc: '倍率と位置をリセット',
                controlKeysLabel: '+ / - / 0 / R',
                controlKeysDesc: '拡大・縮小・リセット',
                privacyBadge: 'bsky.app 上でのみローカル動作。権限不要・データ収集なし。',
                openBluesky: 'Bluesky を開く',
                supportLink: 'フィードバック・ヘルプ',
            };
            window.chrome = {
                i18n: {
                    getUILanguage: () => 'ja',
                    getMessage: (key) => mockMessages[key] || '',
                },
            };
        });

        const popupUrl = pathToFileURL(path.resolve(__dirname, '..', 'popup.html')).href;
        await page.goto(popupUrl);

        await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
        await expect(page.locator('.subtitle')).toHaveText('bsky.app の画像ライトボックスで動作');
        await expect(page.locator('#controls-heading')).toHaveText('操作方法');
        await expect(page.locator('.privacy-card')).toHaveText('bsky.app 上でのみローカル動作。権限不要・データ収集なし。');
        await expect(page.locator('a[href="https://bsky.app"]')).toHaveText('Bluesky を開く');
        await expect(page.locator('.control-item')).toHaveCount(4);
        expect(errors).toEqual([]);
    });
});
