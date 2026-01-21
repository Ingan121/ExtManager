import { definePlugin, Field, DialogButton } from '@steambrew/client';
import { Popup } from 'steam-types/dist/types/Global/managers/PopupManager';
import { mountExtButton } from './ExtButton';
import { createUnmanagedWindow } from './WindowManager';

export let mainWindow: Popup;

export const iconStr = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" fill="white"><path d="M0 0h48v48H0z" fill="none"/><path d="M41 22h-3v-8c0-2.21-1.79-4-4-4h-8V7c0-2.76-2.24-5-5-5s-5 2.24-5 5v3H8c-2.21 0-3.98 1.79-3.98 4l-.01 7.6H7c2.98 0 5.4 2.42 5.4 5.4S9.98 32.4 7 32.4H4.01L4 40c0 2.21 1.79 4 4 4h7.6v-3c0-2.98 2.42-5.4 5.4-5.4 2.98 0 5.4 2.42 5.4 5.4v3H34c2.21 0 4-1.79 4-4v-8h3c2.76 0 5-2.24 5-5s-2.24-5-5-5z"/></svg>`;
export const iconDataUrl = `data:image/svg+xml,${encodeURIComponent(iconStr)}`;
export const icon = <img src={iconDataUrl} style={{width: '16px', height: '16px'}} />;

const SettingsContent = () => {
	return (
		<>
			<Field label="Inspect" description="Inspect with Chrome Developer Tools" icon={icon} bottomSeparator="standard" focusable>
				<DialogButton
					onClick={() => {
						createUnmanagedWindow('chrome://inspect/');
					}}
				>
					Open
				</DialogButton>
			</Field>
		</>
	);
};

function onPopupCreated(popup: Popup | undefined) {
	if (popup) {
		switch (popup.m_strName.split('_')[0]) {
			case 'SP Desktop':
				mainWindow = popup;
			case 'TabbedPopupBrowser':
			case 'OverlayBrowser':
				mountExtButton(popup.m_popup.document);
				break;
		}
	}
}

export default definePlugin(() => {
	console.log('[ExtManager] Plugin loaded');

	mainWindow = g_PopupManager.GetExistingPopup('SP Desktop_uid0');
	if (mainWindow) {
		onPopupCreated(mainWindow);
	}
	g_PopupManager.AddPopupCreatedCallback(onPopupCreated);

	return {
		title: 'ExtManager',
		icon: icon,
		content: <SettingsContent />,
	};
});
