import { Millennium, findModule } from '@steambrew/client';
import { Menu, MenuSeparator, MenuItem, showContextMenu } from '@steambrew/client';
import { createPopupMenu, createUnmanagedWindow, createPopupWindow } from './WindowManager';
import { getEnabledExtensions, getExtensionManifest, dispatchExtensionClickEvent, PrivateExtensionInfo } from './ExtManager';
import { iconDataUrl } from '.';
import { ContextMenu } from './common';

async function waitForElement(sel: string, parent = document): Promise<Element | undefined> {
  return [...(await Millennium.findElement(parent, sel))][0];
}

function createExtButton(): HTMLButtonElement {
  const button = document.createElement('button');
  button.title = 'Extensions';
  button.style = "all: unset; cursor: pointer; display: flex; align-items: center; justify-content: center; width: 16px; height: 16px; margin-left: auto; margin-right: 8px;";
  button.style.background = `url('${iconDataUrl}') no-repeat center / contain`;
  button.classList.add('ext-manager-button');
  button.onclick = (e) => {
    e.stopPropagation();
    openMenu();
  };

  async function onExtItemClick(ext: PrivateExtensionInfo) {
    const manifest = await getExtensionManifest(ext.id);
    const popup = manifest?.js_popup ||
      manifest?.action?.default_popup ||
      manifest?.browser_action?.default_popup ||
      manifest?.page_action?.default_popup;
    if (popup) {
      createPopupMenu(`chrome-extension://${ext.id}/${popup}`, button);
    } else {
      const isMV3 = manifest?.manifest_version === 3;
      const clickRes = await dispatchExtensionClickEvent(ext.id, isMV3);
      if (clickRes) {
        if (typeof clickRes === 'string') {
          createPopupMenu(clickRes, button);
        }
        return;
      }
      if (ext.optionsPage?.url) {
        createPopupWindow(ext.optionsPage.url, 800, 600);
      } else {
        createPopupWindow(`chrome://extensions/?id=${ext.id}`, 800, 600);
      }
    }
  }

  async function openMenu() {
    const menu = (
      <Menu label="Extension Menu">
        {
          (await getEnabledExtensions()).map(ext => (
            <MenuItem key={ext.id} onClick={()=>{onExtItemClick(ext);}}>
              <img src={ext.iconUrl || iconDataUrl} style={{width: '16px', height: '16px', marginRight: '8px', verticalAlign: 'middle'}} />
              {ext.name}
            </MenuItem>
          ))
        }
        <MenuSeparator />
        <MenuItem onClick={()=>{createUnmanagedWindow('https://chromewebstore.google.com/');}}>
          <img src='https://ssl.gstatic.com/chrome/webstore/images/icon_48px.png' style={{width: '16px', height: '16px', marginRight: '8px', verticalAlign: 'middle'}} />
          Install Extensions
        </MenuItem>
        <MenuItem onClick={()=>{createUnmanagedWindow('chrome://extensions/');}}>
          <img src={iconDataUrl} style={{width: '16px', height: '16px', marginRight: '8px', verticalAlign: 'middle'}} />
          Manage Extensions
        </MenuItem>
      </Menu>
    );
    showContextMenu(
      menu,
      button,
      {
        bForcePopup: true,
        bOverlapHorizontal: true,
      }
    ) as ContextMenu;
  }

  return button;
}

export async function mountExtButton(document: Document): Promise<void> {
  console.log('[ExtManager] Mounting Extension Button');
  const classes = {
    steamdesktop: findModule(e => e.FocusBar) as Record<string, string>,
    steamPopupTab: findModule(e => e.BrowserTabIcon) as Record<string, string>,
  };
  const urlBar = await waitForElement(
    `.${classes.steamdesktop.URLBar}, .${classes.steamPopupTab.URLBar}`,
    document,
  );

  if (!urlBar) {
    return;
  }

  if (document.querySelector('.ext-manager-button') !== null) {
    return;
  }

  const extButton = createExtButton();
  urlBar.appendChild(extButton);

  const observer = new MutationObserver(() => {
    mountExtButton(document);
  });
  observer.observe(urlBar, {
    childList: true,
    subtree: true,
  });

  // Remount on entire popup target remount (happens on startup)
  const observer2 = new MutationObserver(() => {
    console.log('[ExtManager] Detected popup target mutation, remounting Ext Button');
    mountExtButton(document);
  });
  observer2.observe(document.querySelector('#popup_target'), {
    childList: true
  });
}
