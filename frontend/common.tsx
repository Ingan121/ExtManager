import { BasicPopup } from 'steam-types/dist/types/Global/managers/PopupManager';

export interface ContextMenu {
  Close?(): void;
  Hide(): void;
  Show(): void;
  SetPopup: (popup: BasicPopup) => void;
  m_popupContextMenu: BasicPopup;
}