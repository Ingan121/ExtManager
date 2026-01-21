import { createOffscreenWindow, AttachedWindowInfo } from "./WindowManager";
import { findTargetByUrl, attachToDocument, executeScriptInDocument, navigateDocument } from "./DevTools";

let extensionsPageSessionId: string = '';
let sharedOffscreenBrowserView: AttachedWindowInfo | null = null;

export interface PrivateExtensionInfo {
    id: string;
    name: string;
    iconUrl?: string; // Data URL of the smallest extension icon
    optionsPage?: {
        openInTab?: boolean;
        url: string;
    }
    state: 'ENABLED' | 'DISABLED';
}

async function initExtensionsPageSession() {
    if (!extensionsPageSessionId) {
        const winInfo = await createOffscreenWindow('chrome://extensions/', true);
        extensionsPageSessionId = winInfo.sessionId || '';
    }
}

// Opening offscreen windows takes some time, so we create a shared offscreen browser view and reuse it for fetching extension info
async function initSharedOffscreenBrowserView() {
    if (!sharedOffscreenBrowserView) {
        sharedOffscreenBrowserView = await createOffscreenWindow('about:blank', true);
    }
}

export async function getExtensionsInfo(): Promise<PrivateExtensionInfo[]> {
    if (!extensionsPageSessionId) {
        await initExtensionsPageSession();
    }
    return await executeScriptInDocument(`chrome.developerPrivate.getExtensionsInfo();`, extensionsPageSessionId);
}

export async function getEnabledExtensions(): Promise<PrivateExtensionInfo[]> {
    const allExtensions = await getExtensionsInfo();
    return allExtensions.filter(ext => ext.state === 'ENABLED');
}

export async function getExtensionManifest(extId: string): Promise<chrome.runtime.Manifest | null> {
    if (!extensionsPageSessionId) {
        await initExtensionsPageSession();
    }
    // This private function seems not that intended for this use, but it's faster than opening chrome-extension://id/manifest.json in an offscreen window and fetching it there by running a script
    const res = await executeScriptInDocument(`chrome.developerPrivate.requestFileSource({extensionId:'${extId}',pathSuffix:'manifest.json',message:'',manifestKey:'invalid!'});`, extensionsPageSessionId);
    if (!res) {
        return null;
    }
    try {
        return JSON.parse(res.beforeHighlight + res.highlight + res.afterHighlight) as chrome.runtime.Manifest;
    } catch (e) {
        console.error('[ExtManager] Failed to parse manifest for', extId, e);
        return null;
    }
}

// 1. Return programmatically set popup URL if set
// 2. If not set, dispatch onClicked event if it has listeners, and return true
// 3. If no popup and no onClicked listeners, return false
export async function dispatchExtensionClickEvent(extId: string, isMV3: boolean, wake: boolean = false): Promise<string | boolean> {
    if (!sharedOffscreenBrowserView) {
        await initSharedOffscreenBrowserView();
    }
    if (isMV3 && wake) {
        await navigateDocument(`chrome-extension://${extId}/manifest.json`, sharedOffscreenBrowserView.sessionId); // Ensure service worker is running
    }
    const target = await findTargetByUrl(`chrome-extension://${extId}`, sharedOffscreenBrowserView?.targetId); // Find existing background script or service worker document
    if (!target) {
        if (isMV3 && !wake) {
            // Try to wake up service worker and retry
            // (Waking up service workers takes some time, so we set wake=true only on the retry)
            console.log('[ExtManager] dispatchExtensionClickEvent: trying to wake up service worker for', extId);
            return await dispatchExtensionClickEvent(extId, isMV3, true);
        }
        return false;
    }
    const sessionId = await attachToDocument(target.targetId);
    const browserAction = `chrome.${isMV3 ? 'action' : 'browserAction'}`;
    const getPopupRes = await executeScriptInDocument(`${browserAction}.getPopup({});`, sessionId);
    if (getPopupRes) {    
        return getPopupRes;
    }
    return await executeScriptInDocument(`if(${browserAction}.onClicked.hasListeners()){${browserAction}.onClicked.dispatch();true;}else false;`, sessionId);
}