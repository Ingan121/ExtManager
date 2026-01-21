import { BasicPopup } from "steam-types/dist/types/Global/managers/PopupManager";
import { showContextMenu, BrowserViewPopup, ChromeDevToolsProtocol } from "@steambrew/client";
import { mainWindow } from ".";
import { ContextMenu } from "./common";
import { findTargetByUrl, waitForBrowserViewTargetByUrl, attachToDocument, navigateDocument, executeScriptInDocument } from "./DevTools";

let contentPageSessionId: string = '';

interface Size {
    width: number;
    height: number;
};

// Create a new popup menu attached to a parent element, loading the specified URL in a BrowserView
// TODO: Make this better, currently a bit janky, expecially regarding focus handling
export async function createPopupMenu(url: string, parent: HTMLElement): Promise<BasicPopup> {
    return new Promise<BasicPopup>((resolve, _) => {
        const sizes: Size = { width: 800, height: 600 };
        let contextMenu: ContextMenu;
        const elem = (
            <div id="extmgr-menu" style={{width: `${sizes.width}px`, height: `${sizes.height + 20}px`, background: 'white', position: 'relative'}}>
                <style>{`
                    button {
                        all: unset;
                        position: absolute;
                        top: 0;
                        right: 0;
                        cursor: pointer;
                        width: 20px;
                        height: 20px;
                        text-align: center;
                    }
                    button:hover {
                        background: rgba(0,0,0,0.1);
                    }
                `}</style>
                <button onClick={()=>{contextMenu.Hide()}}>X</button>
            </div>
        );
        contextMenu = showContextMenu(elem, parent, {
            bForcePopup: true,
            bOverlapHorizontal: true,
        }) as ContextMenu;
        // Workaround to m_popupContextMenu not being set immediately
        contextMenu.SetPopup = async function (popup: BasicPopup) {
            this.m_popupContextMenu = popup;
            const contextMenuWin = popup.m_popup;
            const tempId = Date.now().toString();
            // LoadURL does not allow chrome-extension:// URLs, so load a blank page first and then navigate to the extension URL via DevTools Protocol
            let initialURL = 'about:blank#extmgr-' + tempId;
            const browserView = SteamClient.BrowserView.Create({
                parentPopupBrowserID: contextMenuWin.SteamClient.Browser.GetBrowserID(),
                strInitialURL: initialURL,
            });
            // Always begin with 800x600 to get the correct popup content size later
            browserView.SetBounds(0, 20, 800, 600);
            browserView.SetWindowStackingOrder(1);
            browserView.SetVisible(true);
            browserView.SetFocus(true);
            browserView.on('before-close', () => {
                contextMenu.Hide();
            });
            const target = await waitForBrowserViewTargetByUrl('about:blank#extmgr-' + tempId, browserView);
            if (target) {
                const sessionId = await attachToDocument(target.targetId);
                await navigateDocument(url, sessionId);
                watchPopupLoadAndResize(sessionId, browserView, contextMenuWin, sizes);
            }
            resolve(contextMenu.m_popupContextMenu);
        };
    });
}

export async function watchPopupLoadAndResize(sessionId: string, browserView: BrowserViewPopup, contextMenuWin: Window, reactSizes: Size): Promise<void> {
    async function resizeMenu(size: Size) {
        browserView.SetBounds(0, 20, size.width, size.height);
        const mainWindowPos = await mainWindow.m_popup.SteamClient.Window.GetWindowDimensions();
        const contextMenuPos = await contextMenuWin.SteamClient.Window.GetWindowDimensions(); // Position is relative to main window
        const contextMenuPosMapped = {
            x: mainWindowPos.x + contextMenuPos.x,
            y: mainWindowPos.y + contextMenuPos.y,
            width: contextMenuPos.width,
            height: contextMenuPos.height,
        };
        const prevMenuRight = contextMenuPosMapped.x + contextMenuPosMapped.width;
        const prevMenuBottom = contextMenuPosMapped.y + contextMenuPosMapped.height;
        const isMenuDockedToRight = contextMenuPosMapped.x + contextMenuPosMapped.width < mainWindowPos.x + mainWindowPos.width; // Right side of the menu is within main window
        const isMenuDockedToBottom = contextMenuPos.y < 0; // Top side of the menu is above main window
        reactSizes.width = size.width; // For changing pre-React-render menu size
        reactSizes.height = size.height;
        const menuDiv = contextMenuWin.document.getElementById('extmgr-menu') as HTMLDivElement;
        if (menuDiv) {
            menuDiv.style.width = `${size.width}px`;
            menuDiv.style.height = `${size.height + 20}px`;
        }
        
        // Adjust position to stay docked to the right/bottom side of the main window
        if (isMenuDockedToRight) {
            contextMenuPosMapped.x = prevMenuRight - (size.width);
        }
        if (isMenuDockedToBottom) {
            contextMenuPosMapped.y = prevMenuBottom - (size.height);
        }
        if (isMenuDockedToRight || isMenuDockedToBottom) {
            contextMenuWin.SteamClient.Window.MoveTo(contextMenuPosMapped.x, contextMenuPosMapped.y, true);
        }
    }

    // Get actual size of space occupied by all visible elements in the document, not just body size
    const getActualSizeFn = `
        function getSize() {
            const allElemPos = [];
            for (const elem of document.body.children) {
                if (!elem.checkVisibility()) continue;
                const rect = elem.getBoundingClientRect();
                allElemPos.push({ top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom, outerHTML: elem.outerHTML });
            }
            let minTop = -1;
            let minLeft = -1;
            let maxRight = 0;
            let maxBottom = 0;
            for (const rect of allElemPos) {
                if (minLeft === -1 || rect.left < minLeft) minLeft = rect.left;
                if (minTop === -1 || rect.top < minTop) minTop = rect.top;
                if (rect.right > maxRight) maxRight = rect.right;
                if (rect.bottom > maxBottom) maxBottom = rect.bottom;
            }
            return { width: Math.ceil(maxRight - minLeft), height: Math.ceil(maxBottom - minTop) };
        }
    `;
    const onLoadScript = `
        (async function() {
            ${getActualSizeFn};
            return new Promise((resolve, reject) => {
                if (document.readyState === 'complete') {
                    resolve(getSize());
                    return;
                }
                window.addEventListener('load', () => {
                    resolve(getSize());
                }, { once: true });
            });
        })();
    `;
    const initialSize: Size = await executeScriptInDocument(onLoadScript, sessionId);
    console.log('[ExtManager] watchPopupLoadAndResize: initial size', initialSize);
    await resizeMenu(initialSize);
    const script = `
        (async function() {
            ${getActualSizeFn};
            return new Promise((resolve, reject) => {
                let cnt = 0; // skip 1st resize
                const resizeObserver = new ResizeObserver(entries => {
                    for (let entry of entries) {
                        if (cnt++ === 0) return;
                        const width = entry.contentRect.width;
                        const height = entry.contentRect.height;
                        resolve(getSize());
                        resizeObserver.disconnect();
                    }
                });
                resizeObserver.observe(document.body);
            });
        })();
    `;
    const immediateScript = `(${getActualSizeFn})();`;
    while (true) {
        await executeScriptInDocument(script, sessionId);
        // Temporarily set to full size to correctly get increased body width/height
        browserView.SetBounds(0, 20, 800, 600 + 20);
        const size = await executeScriptInDocument(immediateScript, sessionId);
        console.log('[ExtManager] watchPopupLoadAndResize: resizing to', size);
        await resizeMenu(size);
    }
}

// Create a new "unmanaged" full Chromium browser UI window via DevTools Protocol
// "Unmanaged" means the window is not controlled by Steam's CEF event handlers and managed solely via the Chromium/CEF code
// No forced file dialogs on downloads, no weird popup/navigation behavior, appropriate 'choose folder' dialog when clicking 'load unpacked extension', etc.
export async function createUnmanagedWindow(url: string): Promise<string> {
    const res = await ChromeDevToolsProtocol.send('Target.createTarget', { url: url });
    return res.targetId;
}

export interface AttachedWindowInfo {
    targetId?: string;
    sessionId?: string;
    window?: Window;
    browserView?: BrowserViewPopup;
}

// Create a new offscreen window that is not visible to the user
// Used for putting privileged Chrome WebUI pages background and calling their privileged APIs through DevTools Protocol
// alwaysAttach forces attaching via DevTools Protocol even for non-extension URLs
export async function createOffscreenWindow(url: string, alwaysAttach: boolean = false): Promise<AttachedWindowInfo> {
    const tempId = Date.now().toString();
    const shouldNavWithDevTools = url.startsWith('chrome-extension://');
    let initialURL = shouldNavWithDevTools ? 'about:blank' : url;
    if (shouldNavWithDevTools || alwaysAttach) {
        initialURL += '#extmgr-' + tempId;
    }
    // LoadURL does not allow chrome-extension:// URLs, so load a blank page first and then navigate to the extension URL via DevTools Protocol
    const browserView = SteamClient.BrowserView.Create({
        parentPopupBrowserID: mainWindow.m_popup.SteamClient.Browser.GetBrowserID(),
        strInitialURL: initialURL,
    });
    browserView.SetVisible(false);
    if (!shouldNavWithDevTools && !alwaysAttach) {
        return { browserView };
    }
    const target = await waitForBrowserViewTargetByUrl(initialURL, browserView);
    if (target) {
        const sessionId = await attachToDocument(target.targetId);
        if (shouldNavWithDevTools) {
            await navigateDocument(url, sessionId);
        }
        return { targetId: target.targetId, sessionId, browserView };
    }
    throw new Error('Failed to create offscreen window');
}

// Call window.open from a content page to create a navigable popup window
// window.open('about:blank?browserType=3&createflags=0') from SharedJSContext:
// Somehow it blocks all navigation, unless steamwebhelper.exe was restarted while steam.exe is running
// Navigation is only allowed in the latter case, and createflags is explicitly set to one without OverrideRedirect,
// otherwise it fails with ERR_ABORTED
export async function createPopupWindow(url: string, width: number, height: number): Promise<AttachedWindowInfo> {
    const tempId = Date.now();
    const left = Math.floor((mainWindow.m_popup.screen.width - width) / 2);
    const top = Math.floor((mainWindow.m_popup.screen.height - height) / 2);
    // Find main window's content page target
    const contentPage = await findTargetByUrl('https://store.steampowered.com/') ||
        await findTargetByUrl('https://steamcommunity.com/') ||
        await findTargetByUrl('data:text/html,<body><%2Fbody>'); // When the library page is open
    contentPageSessionId = await attachToDocument(contentPage.targetId);
    const shouldNavWithDevTools = url.startsWith('chrome-extension://') || url.startsWith('chrome://');
    const initialURL = shouldNavWithDevTools ? `about:blank#extmgr-${tempId}` : url;
    // Trying to retrieve the window reference will fail due to 'object reference chain too long' error, so just ignore it
    await executeScriptInDocument(`window.open('${initialURL}', 'extmgr-popup-${tempId}', 'width=${width},height=${height},left=${left},top=${top}');null`, contentPageSessionId);
    if (shouldNavWithDevTools) {
        const target = await findTargetByUrl(initialURL);
        if (target) {
            const sessionId = await attachToDocument(target.targetId);
            await navigateDocument(url, sessionId);
            return { targetId: target.targetId, sessionId };
        }
    }
    return {};
}
