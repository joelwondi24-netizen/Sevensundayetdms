import React, { useId, useState } from 'react';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';

export interface PasswordInputProps {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  required?: boolean;
  minLength?: number;
  autoComplete?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  name?: string;
  id?: string;
  className?: string;
  wrapperClassName?: string;
  leftIcon?: React.ReactNode;
  showStrength?: boolean;
  showPreviewBox?: boolean;
  previewLabel?: string;
  compact?: boolean;
  visible?: boolean;
  onVisibilityChange?: (visible: boolean) => void;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  value,
  onChange,
  placeholder,
  required,
  minLength,
  autoComplete,
  autoFocus,
  disabled,
  name,
  id,
  className = '',
  wrapperClassName = '',
  leftIcon,
  showStrength = false,
  showPreviewBox = true,
  previewLabel,
  compact = false,
  visible: controlledVisible,
  onVisibilityChange,
}) => {
  const { t } = useI18n();
  const autoId = useId();
  const inputId = id || autoId;
  const [internalVisible, setInternalVisible] = useState(false);

  const isVisible = controlledVisible !== undefined ? controlledVisible : internalVisible;
  const toggleVisible = () => {
    const next = !isVisible;
    if (controlledVisible === undefined) {
      setInternalVisible(next);
    }
    onVisibilityChange?.(next);
  };

  const hasMinLen = value.length >= 8;
  const hasLetter = /[A-Za-z]/.test(value);
  const hasNumber = /[0-9]/.test(value);
  const paddingLeftClass = leftIcon ? '!pl-9' : '';
  const paddingRightClass = compact ? '!pr-16' : '!pr-24';

  return (
    <div className={`space-y-1.5 ${wrapperClassName}`}>
      <div className="relative">
        {leftIcon && (
          <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
            {leftIcon}
          </div>
        )}
        <input
          id={inputId}
          name={name}
          type={isVisible ? 'text' : 'password'}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          disabled={disabled}
          placeholder={placeholder}
          value={value}
          onChange={onChange}
          className={`${className} ${paddingLeftClass} ${paddingRightClass}`}
        />
        <button
          type="button"
          onClick={toggleVisible}
          aria-label={isVisible ? t('auth.hidePassword', 'Hide password') : t('auth.previewPassword', 'Preview password')}
          aria-pressed={isVisible}
          title={isVisible ? t('auth.hidePassword', 'Hide password') : t('auth.previewPassword', 'Preview password to see')}
          className={`absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-md font-semibold transition-colors ${
            compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'
          } ${
            isVisible
              ? 'bg-[#EAF4FF] text-[#087CEB] dark:bg-sky-950/70 dark:text-sky-300 border border-[#087CEB]/35'
              : 'bg-slate-100 hover:bg-[#EAF4FF] text-slate-600 hover:text-[#087CEB] dark:bg-slate-700/80 dark:hover:bg-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600'
          }`}
        >
          {isVisible ? <EyeOff className="w-3.5 h-3.5 shrink-0" /> : <Eye className="w-3.5 h-3.5 shrink-0" />}
          <span>{isVisible ? t('auth.hide', 'Hide') : t('auth.preview', 'Preview')}</span>
        </button>
      </div>

      {showPreviewBox && isVisible && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#087CEB]/30 bg-[#EAF4FF]/60 dark:bg-sky-950/30 dark:border-sky-800/70 ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Eye className="w-3.5 h-3.5 text-[#087CEB] shrink-0" />
            <span className="font-semibold text-slate-600 dark:text-slate-300 shrink-0">
              {previewLabel || t('auth.enteredPreview', 'Entered Preview')}:
            </span>
            <span
              data-no-translate="true"
              className="notranslate font-mono font-semibold text-[#172033] dark:text-white break-all select-all bg-white/80 dark:bg-slate-900/70 px-1.5 py-0.5 rounded border border-slate-200/80 dark:border-slate-700"
            >
              {value ? value : t('auth.emptyPreview', '(none typed yet)')}
            </span>
          </div>
          <span className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400 shrink-0">
            {value.length} {t('auth.chars', 'chars')}
          </span>
        </div>
      )}

      {showStrength && value.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
              hasMinLen
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                : 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
            }`}
          >
            <CheckCircle2 className="w-3 h-3" />
            8+ chars ({value.length})
          </span>
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
              hasLetter
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                : 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
            }`}
          >
            <CheckCircle2 className="w-3 h-3" />
            Letter (A-z)
          </span>
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
              hasNumber
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                : 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
            }`}
          >
            <CheckCircle2 className="w-3 h-3" />
            Number (0-9)
          </span>
        </div>
      )}
    </div>
  );
};
