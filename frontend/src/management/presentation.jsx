import { createContext, useContext } from 'react';
import { createPortal as reactPortal } from 'react-dom';

export const ManagementContext = createContext(false);
export const useManagement = () => useContext(ManagementContext);

// Context follows React portals. Only management dialogs receive the scoped
// presentation; the same shared controls keep their public/Buyer appearance.
function PortalFrame({ children }) {
  return useManagement() ? <div className="management-surface management-portal">{children}</div> : children;
}
export function createPortal(children, container, key) {
  return reactPortal(<PortalFrame>{children}</PortalFrame>, container, key);
}
export function managementIcon(Icon, fallback = null) {
  return function PresentationIcon({ managementLabel = fallback, ...props }) {
    return useManagement()
      ? managementLabel && <span className="management-action-label">{managementLabel}</span>
      : <Icon {...props} />;
  };
}
export function PublicOnly({ children }) {
  return useManagement() ? null : children;
}
