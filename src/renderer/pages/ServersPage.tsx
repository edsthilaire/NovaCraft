import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Server,
  Plus,
  Copy,
  Trash2,
  Star,
  Activity,
  Play,
  Users,
  Check,
  AlertCircle,
  Loader2,
  RefreshCw
} from 'lucide-react';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Modal } from '../components/Modal';
import type { ServerInfo, ServerPingResult } from '../../shared/types';

interface ExtendedServerInfo extends ServerInfo {
  pingResult?: ServerPingResult;
  pinging?: boolean;
}

export const ServersPage: React.FC = () => {
  const { t } = useTranslation();

  const [servers, setServers] = useState<ExtendedServerInfo[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add Server Modal
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [serverName, setServerName] = useState<string>('');
  const [serverAddress, setServerAddress] = useState<string>('');
  const [serverPort, setServerPort] = useState<string>('25565');
  const [modalSubmitting, setModalSubmitting] = useState<boolean>(false);

  const fetchServers = async () => {
    setLoading(true);
    try {
      if (window.api?.servers?.getAll) {
        const list = await window.api.servers.getAll();
        const extended: ExtendedServerInfo[] = (list || []).map((s) => ({
          ...s,
          pinging: true
        }));
        setServers(extended);

        // Ping each server asynchronously
        extended.forEach(async (srv) => {
          try {
            if (window.api?.servers?.ping) {
              const ping = await window.api.servers.ping(srv.address);
              setServers((prev) =>
                prev.map((item) =>
                  item.id === srv.id ? { ...item, pingResult: ping, pinging: false } : item
                )
              );
            }
          } catch {
            setServers((prev) =>
              prev.map((item) =>
                item.id === srv.id ? { ...item, pinging: false } : item
              )
            );
          }
        });
      }
    } catch (err) {
      console.error('Error fetching servers:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchServers();
  }, []);

  const handleAddServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serverName.trim() || !serverAddress.trim()) return;

    setModalSubmitting(true);
    try {
      const fullAddress =
        serverPort && serverPort !== '25565'
          ? `${serverAddress.trim()}:${serverPort.trim()}`
          : serverAddress.trim();

      if (window.api?.servers?.add) {
        const newServer = await window.api.servers.add({
          name: serverName.trim(),
          address: fullAddress,
          pinned: false
        });
        setServers((prev) => [...prev, { ...newServer, pinging: true }]);

        // Ping newly added server
        if (window.api?.servers?.ping) {
          window.api.servers.ping(fullAddress).then((ping) => {
            setServers((prev) =>
              prev.map((item) =>
                item.id === newServer.id ? { ...item, pingResult: ping, pinging: false } : item
              )
            );
          });
        }
      }

      setIsModalOpen(false);
      setServerName('');
      setServerAddress('');
      setServerPort('25565');
    } catch (err) {
      console.error('Error adding server:', err);
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      if (window.api?.servers?.delete) {
        await window.api.servers.delete(id);
        setServers((prev) => prev.filter((s) => s.id !== id));
      }
    } catch (err) {
      console.error('Error deleting server:', err);
    }
  };

  const handleToggleFavorite = async (srv: ExtendedServerInfo) => {
    try {
      const updatedPinned = !srv.pinned;
      if (window.api?.servers?.update) {
        await window.api.servers.update(srv.id, { pinned: updatedPinned });
      }
      setServers((prev) =>
        prev.map((s) => (s.id === srv.id ? { ...s, pinned: updatedPinned } : s))
      );
    } catch (err) {
      console.error('Error updating server favorite status:', err);
    }
  };

  const copyToClipboard = (srv: ExtendedServerInfo) => {
    navigator.clipboard.writeText(srv.address);
    setCopiedId(srv.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden p-6 gap-5">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Server className="w-5 h-5 text-blue-400" />
            {t('servers.title')}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">{t('servers.subtitle')}</p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={fetchServers}
            loading={loading}
            icon={<RefreshCw className="w-4 h-4" />}
          >
            {t('common.refresh')}
          </Button>

          <Button
            variant="primary"
            onClick={() => setIsModalOpen(true)}
            icon={<Plus className="w-4 h-4" />}
          >
            {t('servers.addServer')}
          </Button>
        </div>
      </div>

      {/* Servers List */}
      {loading && servers.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
          <span className="text-xs">{t('common.loading')}</span>
        </div>
      ) : servers.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-slate-800 rounded-2xl p-8 text-center">
          <div className="w-16 h-16 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 mb-4">
            <Server className="w-8 h-8" />
          </div>
          <h3 className="text-base font-semibold text-white mb-1">{t('servers.noServers')}</h3>
          <p className="text-xs text-slate-400 max-w-sm mb-5">{t('servers.noServersDesc')}</p>
          <Button
            variant="primary"
            onClick={() => setIsModalOpen(true)}
            icon={<Plus className="w-4 h-4" />}
          >
            {t('servers.addServer')}
          </Button>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {servers.map((srv) => {
            const isOnline = srv.pingResult?.online;
            return (
              <div
                key={srv.id}
                className="p-4 bg-slate-900 border border-slate-800 hover:border-slate-700/80 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all shadow-md group"
              >
                {/* Left: Info */}
                <div className="flex items-center gap-3.5 min-w-0">
                  <button
                    onClick={() => handleToggleFavorite(srv)}
                    className="text-slate-500 hover:text-amber-400 transition-colors"
                  >
                    <Star
                      className={`w-5 h-5 ${
                        srv.pinned ? 'text-amber-400 fill-amber-400' : ''
                      }`}
                    />
                  </button>

                  <div className="w-10 h-10 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-blue-400 font-bold shrink-0">
                    <Server className="w-5 h-5" />
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-sm text-white truncate max-w-[200px]">
                        {srv.name}
                      </h3>

                      {/* Ping badge */}
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          srv.pinging
                            ? 'bg-slate-800 text-slate-400'
                            : isOnline
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : 'bg-red-500/10 text-red-400 border border-red-500/20'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            srv.pinging
                              ? 'bg-slate-400 animate-pulse'
                              : isOnline
                              ? 'bg-emerald-400'
                              : 'bg-red-400'
                          }`}
                        />
                        {srv.pinging
                          ? t('servers.checking')
                          : isOnline
                          ? t('servers.online')
                          : t('servers.offline')}
                      </span>
                    </div>

                    <p className="text-xs text-slate-400 truncate mt-0.5">{srv.address}</p>

                    {srv.pingResult && isOnline && (
                      <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-1">
                        {srv.pingResult.players && (
                          <span className="flex items-center gap-1">
                            <Users className="w-3 h-3 text-slate-400" />
                            {srv.pingResult.players.online} / {srv.pingResult.players.max}
                          </span>
                        )}
                        {srv.pingResult.latencyMs !== undefined && (
                          <span className="flex items-center gap-1">
                            <Activity className="w-3 h-3 text-emerald-400" />
                            {srv.pingResult.latencyMs} ms
                          </span>
                        )}
                        {srv.pingResult.version && (
                          <span className="text-slate-400">{srv.pingResult.version}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Actions */}
                <div className="flex items-center gap-2 self-end sm:self-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => copyToClipboard(srv)}
                    icon={
                      copiedId === srv.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )
                    }
                  >
                    {copiedId === srv.id ? t('common.copied') : t('servers.copyAddress')}
                  </Button>

                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Play className="w-3.5 h-3.5 fill-current" />}
                  >
                    {t('servers.quickConnect')}
                  </Button>

                  <button
                    onClick={() => handleDelete(srv.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Server Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={t('servers.addServer')}
        maxWidth="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setIsModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={modalSubmitting}
              onClick={handleAddServer}
            >
              {t('common.create')}
            </Button>
          </>
        }
      >
        <form onSubmit={handleAddServer} className="space-y-4">
          <Input
            label={t('servers.serverName')}
            placeholder={t('servers.serverNamePlaceholder')}
            value={serverName}
            onChange={(e) => setServerName(e.target.value)}
            required
          />

          <Input
            label={t('servers.serverAddress')}
            placeholder={t('servers.serverAddressPlaceholder')}
            value={serverAddress}
            onChange={(e) => setServerAddress(e.target.value)}
            required
          />

          <Input
            label={t('servers.serverPort')}
            placeholder="25565"
            value={serverPort}
            onChange={(e) => setServerPort(e.target.value)}
          />
        </form>
      </Modal>
    </div>
  );
};
