import { useEffect, useCallback } from 'react';

export interface KeyboardShortcutsConfig {
  onSearchFocus?: () => void;
  onCreateBounty?: () => void;
  onShowHelp?: () => void;
}

/**
 * Hook to handle global keyboard shortcuts.
 * - `/` : Focus search input
 * - `n` : Open the create-bounty page
 * - `?` : Show keyboard shortcuts help dialog
 *
 * Shortcuts are ignored while focus is inside an input, textarea or
 * contenteditable element, and when Ctrl/Meta/Alt is held so browser
 * shortcuts keep working. Escape is handled by ModalWrapper.
 */
export function useKeyboardShortcuts({
  onSearchFocus,
  onCreateBounty,
  onShowHelp,
}: KeyboardShortcutsConfig) {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // Don't trigger shortcuts when typing in inputs
      const target = e.target instanceof HTMLElement ? e.target : null;
      const isEditable =
        target !== null &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (isEditable || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      switch (e.key) {
        case '/':
          e.preventDefault();
          onSearchFocus?.();
          break;
        case 'n':
          e.preventDefault();
          onCreateBounty?.();
          break;
        case '?':
          e.preventDefault();
          onShowHelp?.();
          break;
      }
    },
    [onSearchFocus, onCreateBounty, onShowHelp]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
}
