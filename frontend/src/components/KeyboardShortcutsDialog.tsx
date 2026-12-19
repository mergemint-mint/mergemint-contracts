import React from 'react';
import { ModalWrapper } from './ModalWrapper';

export interface KeyboardShortcutsDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUTS: ReadonlyArray<{ key: string; action: string }> = [
  { key: '/', action: 'Focus search' },
  { key: 'n', action: 'Create a new bounty' },
  { key: '?', action: 'Show keyboard shortcuts' },
  { key: 'Esc', action: 'Close modal' },
];

/**
 * Dialog displaying available keyboard shortcuts for power users.
 * ModalWrapper supplies role="dialog", aria-modal="true" and Escape handling.
 */
export function KeyboardShortcutsDialog({ isOpen, onClose }: KeyboardShortcutsDialogProps) {
  return (
    <ModalWrapper isOpen={isOpen} onClose={onClose}>
      <div className="bg-white rounded-lg shadow-lg p-6 max-w-md w-full mx-4">
        <h2 className="text-xl font-bold mb-4">Keyboard Shortcuts</h2>
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-gray-200">
              <th scope="col" className="pb-2 font-semibold text-gray-600">Shortcut</th>
              <th scope="col" className="pb-2 font-semibold text-gray-600">Action</th>
            </tr>
          </thead>
          <tbody>
            {SHORTCUTS.map(({ key, action }) => (
              <tr key={key} className="border-b border-gray-100 last:border-b-0">
                <td className="py-2 pr-4">
                  <kbd className="bg-gray-100 border border-gray-300 rounded px-2 py-1 text-sm font-mono">
                    {key}
                  </kbd>
                </td>
                <td className="py-2 text-gray-700">{action}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full bg-blue-600 text-white py-2 rounded hover:bg-blue-700 transition-colors font-medium"
        >
          Close
        </button>
      </div>
    </ModalWrapper>
  );
}
