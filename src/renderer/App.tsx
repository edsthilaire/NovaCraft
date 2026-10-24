import React, { useEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import './locales/i18n';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { HomePage } from './pages/HomePage';
import { InstancesPage } from './pages/InstancesPage';
import { VersionsPage } from './pages/VersionsPage';
import { ModsPage } from './pages/ModsPage';
import { ModpacksPage } from './pages/ModpacksPage';
import { ServersPage } from './pages/ServersPage';
import { AccountsPage } from './pages/AccountsPage';
import { SettingsPage } from './pages/SettingsPage';
import { DownloadsPage } from './pages/DownloadsPage';
import { SkinsPage } from './pages/SkinsPage';

export const App: React.FC = () => {
  useEffect(() => {
    void window.api?.settings?.get<boolean>('animationsEnabled', true)
      .then((enabled) => {
        document.documentElement.dataset.animations = enabled === false ? 'off' : 'on';
      })
      .catch(() => {
        document.documentElement.dataset.animations = 'on';
      });
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden select-none">
      {/* Top Custom Window TitleBar */}
      <TitleBar />

      {/* Main App Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Navigation Sidebar */}
        <Sidebar />

        {/* Right Dynamic Page Content */}
        <main className="flex-1 flex flex-col overflow-hidden bg-slate-950/80">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/instances" element={<InstancesPage />} />
            <Route path="/versions" element={<VersionsPage />} />
            <Route path="/mods" element={<ModsPage />} />
            <Route path="/modpacks" element={<ModpacksPage />} />
            <Route path="/servers" element={<ServersPage />} />
            <Route path="/accounts" element={<AccountsPage />} />
            <Route path="/skins" element={<SkinsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/downloads" element={<DownloadsPage />} />
          </Routes>
        </main>
      </div>
    </div>
  );
};

export default App;
