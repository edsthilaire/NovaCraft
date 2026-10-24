import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Minus, Square, Copy, X, Gamepad2 } from 'lucide-react';

export const TitleBar: React.FC = () => {
  const { t } = useTranslation();
  const [isMaximized, setIsMaximized] = useState<boolean>(false);

  useEffect(() => {
    // Check initial state
    if (window.api?.window?.isMaximized) {
      window.api.window.isMaximized().then(setIsMaximized).catch(() => {});
    }

    // Subscribe to maximized changes
    let unsubscribe: (() => void) | undefined;
    if (window.api?.window?.onMaximizedChange) {
      unsubscribe = window.api.window.onMaximizedChange((maximized) => {
        setIsMaximized(maximized);
      });
    }

    return () => {
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, []);

  const handleMinimize = async () => {
    try {
      await window.api?.window?.minimize();
    } catch (err) {
      console.error('Failed to minimize window:', err);
    }
  };

  const handleMaximize = async () => {
    try {
      await window.api?.window?.maximize();
    } catch (err) {
      console.error('Failed to maximize window:', err);
    }
  };

  const handleClose = async () => {
    try {
      await window.api?.window?.close();
    } catch (err) {
      console.error('Failed to close window:', err);
    }
  };

  return (
    <header className="h-9 w-full bg-slate-950/90 border-b border-slate-800/80 flex items-center justify-between select-none z-50 titlebar-drag shrink-0 backdrop-blur-md">
      {/* Left: App icon and title */}
      <div className="flex items-center gap-2.5 px-3">
        <div className="w-5 h-5 rounded-md bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white shadow-sm shadow-blue-500/30">
          <Gamepad2 className="w-3.5 h-3.5" />
        </div>
        <span className="text-xs font-semibold tracking-wide text-slate-200">
          NovaCraft Launcher
        </span>
      </div>

      {/* Right: Window Controls */}
      <div className="flex items-center h-full titlebar-no-drag">
        <button
          onClick={handleMinimize}
          className="h-full px-3.5 flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          title={t('titlebar.minimize')}
          aria-label={t('titlebar.minimize')}
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={handleMaximize}
          className="h-full px-3.5 flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          title={isMaximized ? t('titlebar.restore') : t('titlebar.maximize')}
          aria-label={isMaximized ? t('titlebar.restore') : t('titlebar.maximize')}
        >
          {isMaximized ? (
            <Copy className="w-3.5 h-3.5 rotate-90" />
          ) : (
            <Square className="w-3.5 h-3.5" />
          )}
        </button>

        <button
          onClick={handleClose}
          className="h-full px-3.5 flex items-center justify-center text-slate-400 hover:text-white hover:bg-red-600 transition-colors"
          title={t('titlebar.close')}
          aria-label={t('titlebar.close')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
