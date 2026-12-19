import React, { useState } from 'react';
import { createPortal } from 'react-dom';

interface TemplateNameDialogProps {
  initial: string;
  onSave: (name: string) => void;
  onClose: () => void;
}

export const TemplateNameDialog: React.FC<TemplateNameDialogProps> = ({
  initial,
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(initial);
  return createPortal(
    <div
      className="ui-scrim ui-alert fixed inset-0 z-[105] flex items-start justify-center p-4 pt-[18dvh]"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (name.trim()) onSave(name.trim());
        }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xs rounded-[22px] bg-elevated p-4 text-[13px] text-ink shadow-float"
      >
        <label className="block font-semibold">
          Template name
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-2 w-full rounded-md border border-line bg-transparent px-2.5 py-2 text-[16px] font-normal outline-none focus:border-accent"
          />
        </label>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-2">
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="rounded-lg bg-accent px-4 py-2 font-semibold text-white disabled:opacity-40"
          >
            Save
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};
