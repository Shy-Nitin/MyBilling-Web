import React from "react";
import { AlertTriangle, Info, Loader2 } from "lucide-react";
import { Modal } from "./Modal";

export interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm?: () => void | Promise<void>;
  title: string;
  subtitle?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: "danger" | "warning" | "info";
  isLoading?: boolean;
  hideCancel?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  subtitle,
  message,
  confirmText = "Confirm",
  cancelText = "Cancel",
  variant = "danger",
  isLoading = false,
  hideCancel = false,
}) => {
  const styles = {
    danger: {
      box: "bg-rose-50 border-rose-200 text-rose-900",
      icon: "text-rose-600",
      btn: "bg-rose-600 hover:bg-rose-700 text-white",
      Icon: AlertTriangle,
    },
    warning: {
      box: "bg-amber-50 border-amber-200 text-amber-900",
      icon: "text-amber-600",
      btn: "bg-amber-600 hover:bg-amber-700 text-white",
      Icon: AlertTriangle,
    },
    info: {
      box: "bg-indigo-50 border-indigo-200 text-indigo-950",
      icon: "text-primary",
      btn: "bg-primary-container hover:bg-primary text-white",
      Icon: Info,
    },
  }[variant];

  const IconComp = styles.Icon;

  return (
    <Modal
      isOpen={isOpen}
      onClose={isLoading ? () => {} : onClose}
      title={title}
      subtitle={subtitle}
      maxWidth="max-w-md"
    >
      <div className="flex flex-col gap-4 py-1">
        <div className={`p-3.5 border rounded-xl flex items-start gap-3 ${styles.box}`}>
          <IconComp className={`w-5 h-5 shrink-0 mt-0.5 ${styles.icon}`} />
          <p className="text-xs leading-relaxed font-medium">{message}</p>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          {!hideCancel && (
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-50"
            >
              {cancelText}
            </button>
          )}
          <button
            type="button"
            disabled={isLoading}
            onClick={async () => {
              if (onConfirm) {
                await onConfirm();
              } else {
                onClose();
              }
            }}
            className={`px-4 py-2 text-xs font-semibold rounded-lg shadow-xs transition-colors flex items-center gap-1.5 disabled:opacity-60 ${styles.btn}`}
          >
            {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{isLoading ? "Processing..." : confirmText}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default ConfirmDialog;
