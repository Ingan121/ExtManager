import { ChromeDevToolsProtocol, BrowserViewPopup } from '@steambrew/client';
import { Protocol } from 'devtools-protocol';

export async function getTargets(): Promise<Protocol.Target.TargetInfo[]> {
    const res = await ChromeDevToolsProtocol.send('Target.getTargets');
    return res.targetInfos;
}

export async function findTargetByUrl(url: string, exceptTargetId?: string): Promise<Protocol.Target.TargetInfo | undefined> {
    const targets = await getTargets();
    return targets.find(t => t.url.startsWith(url) && t.targetId !== exceptTargetId);
}

export async function waitForBrowserViewTargetByUrl(url: string, browserView: BrowserViewPopup): Promise<Protocol.Target.TargetInfo> {
    return new Promise<Protocol.Target.TargetInfo>(async (resolve, _) => {
        //console.log('[ExtManager] waitForBrowserViewTargetByUrl: waiting for target with URL', url);
        const target = await findTargetByUrl(url);
        if (target) {
            resolve(target);
        } else {
            async function onLoad() {
                const target = await findTargetByUrl(url);
                if (target) {
                    browserView.off('start-loading', onLoad);
                    resolve(target);
                }
            }
            browserView.on('start-loading', onLoad);
        }
    });
}

export async function attachToDocument(targetId: string): Promise<string> {
    const attachRes = await ChromeDevToolsProtocol.send('Target.attachToTarget', {
        targetId: targetId,
        flatten: true
    });
    const sessionId = attachRes.sessionId;
    if (!sessionId) {
        throw new Error('Failed to attach to document');
    }
    return sessionId;
}

export async function navigateDocument(url: string, sessionId?: string): Promise<void> {
    const navRes = await ChromeDevToolsProtocol.send('Page.navigate', {
        url: url,
    }, sessionId);
    if (navRes.errorText) {
        throw new Error('Failed to navigate document: ' + navRes.errorText);
    }
}

export async function executeScriptInDocument(script: string, sessionId?: string): Promise<any> {
    const evalRes = await ChromeDevToolsProtocol.send('Runtime.evaluate', {
        expression: script,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
    }, sessionId);
    //console.log('[ExtManager] executeScriptInDocument:', evalRes);
    if (evalRes.exceptionDetails) {
        //console.log('[ExtManager] Error while executing the following script:', script);
        throw new Error('Failed to execute script in document: ' + evalRes.exceptionDetails.text);
    }
    return evalRes.result.value;
}

export async function closeTarget(targetId: string): Promise<void> {
    ChromeDevToolsProtocol.sendNoResponse('Target.closeTarget', {
        targetId: targetId,
    });
}

export async function closePage(sessionId: string): Promise<void> {
    ChromeDevToolsProtocol.send('Page.close', undefined, sessionId);
}