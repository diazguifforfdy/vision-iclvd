import React, { useState, useEffect, useRef } from 'react';
import {
  Settings, Heart, Wifi, X, Sparkles, RotateCcw, FolderOpen, ExternalLink, QrCode,
  ChevronRight, Monitor, Smartphone, Copy, Check, Shield, Database, RefreshCw,
  Globe, Users, HelpCircle, BookOpen,
} from 'lucide-react';
import { useStore } from '../../store';
import { AMBIENT_PRESETS } from '../AmbientBackground';
import { FUENTES, TRANSICIONES_PROYECTOR } from '../../utils/songUtils';
import { getProLicenseToken, setProLicenseToken, clearProLicenseToken } from '../../utils/proLicense';

const PAYPAL_URL = 'https://www.paypal.com/donate/?hosted_button_id=REEMPLAZAR_AQUI';
const WEBSITE_URL = 'https://vision-iclvd.vercel.app/';
const WHATSAPP_COMMUNITY_URL = 'https://chat.whatsapp.com/Hb0SN4NYKJA4rhl8GTOTOX';

function abrirEnlaceExterno(url) {
  if (typeof window !== 'undefined' && window.electronAPI?.openExternal) {
    window.electronAPI.openExternal(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export default function SettingsDrawer({
  settingsTab,
  setSettingsTab,
  onClose,
  versionApp,
  mostrarAviso,
  remoteStatus,
  onToggleRemote,
  onUpdateRemotePin,
  onOpenWhatsNew,
  onOpenOnboarding,
  uiScale = 'auto',
  onChangeUiScale,
}) {
  const {
    fuente, negrita, autoSize, tamanoLetra, tamanoMaximoAuto, mayusculas,
    colorTexto, colorSombra, sombraBlur, sombraOpacidad, interlineado,
    paddingSuperior, paddingLateral, strokeWidth, strokeColor,
    alineacionVertical, alineacionHorizontal, iluminacion,
    ambientePreset, transicion, mostrarBarraInferior,
    aspectRatio, mostrarGuiasSeguras, modoVentanaProyector,
    setEstado, aplicarAmbiente, resetEstilos,
  } = useStore();

  const panelRef = useRef(null);
  const [mostrarDatosBancarios, setMostrarDatosBancarios] = useState(false);
  const [pinInput, setPinInput] = useState(remoteStatus?.pin || '');
  const [portInput, setPortInput] = useState(String(remoteStatus?.port || 3550));
  const [copiedKey, setCopiedKey] = useState('');
  const [dbStatus, setDbStatus] = useState(null);
  const [proLicenseInput, setProLicenseInput] = useState(() => getProLicenseToken());
  const [proActive, setProActive] = useState(() => Boolean(getProLicenseToken()));

  useEffect(() => {
    setPinInput(remoteStatus?.pin || '');
    if (remoteStatus?.port) setPortInput(String(remoteStatus.port));
  }, [remoteStatus?.pin, remoteStatus?.port]);

  useEffect(() => {
    if (settingsTab === 'acerca' && window.electronAPI?.mensajes?.status) {
      window.electronAPI.mensajes.status().then(setDbStatus).catch(() => {});
    }
  }, [settingsTab]);

  // Cierre automático al hacer clic fuera del panel lateral o presionar Escape
  useEffect(() => {
    const handlePointerDown = (e) => {
      if (!panelRef.current) return;
      if (panelRef.current.contains(e.target)) return;
      if (e.target && e.target.closest && e.target.closest('[data-settings-toggle="true"]')) return;
      onClose?.();
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const copyText = (key, text) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      mostrarAviso('Enlace copiado al portapapeles.');
      setTimeout(() => setCopiedKey(''), 1800);
    }).catch(() => {});
  };

  return (
    <aside
      ref={panelRef}
      aria-label="Panel vertical de ajustes"
      className="w-[385px] xl:w-[420px] shrink-0 h-full bg-[#0b0f17] border-l border-white/[0.1] shadow-2xl flex flex-col z-40 overflow-hidden"
    >
      {/* Cabecera fija del panel vertical */}
      <div className="px-4 py-3 border-b border-white/[0.08] bg-white/[0.02] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Settings size={16} className="text-emerald-400" />
          <span className="text-xs font-bold uppercase tracking-widest text-zinc-100">Ajustes</span>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition"
          title="Cerrar panel de configuración (o clic afuera)"
        >
          <X size={16} />
        </button>
      </div>

      {/* Pestañas verticales compactas */}
      <div className="grid grid-cols-3 border-b border-white/[0.08] bg-zinc-950/40 shrink-0">
        <button
          onClick={() => setSettingsTab('estilos')}
          className={`inline-flex items-center justify-center gap-1.5 px-2 py-2.5 text-[11px] font-bold border-b-2 transition ${
            settingsTab === 'estilos'
              ? 'border-emerald-500 text-emerald-300 bg-emerald-500/10'
              : 'border-transparent text-zinc-400 hover:text-white'
          }`}
        >
          <Settings size={13} /> Estilos
        </button>
        <button
          onClick={() => setSettingsTab('remoto')}
          className={`inline-flex items-center justify-center gap-1.5 px-2 py-2.5 text-[11px] font-bold border-b-2 transition ${
            settingsTab === 'remoto'
              ? 'border-amber-500 text-amber-200 bg-amber-500/10'
              : 'border-transparent text-zinc-400 hover:text-white'
          }`}
        >
          <Wifi size={13} /> WiFi
          {remoteStatus?.running && (
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          )}
        </button>
        <button
          onClick={() => setSettingsTab('acerca')}
          className={`inline-flex items-center justify-center gap-1.5 px-2 py-2.5 text-[11px] font-bold border-b-2 transition ${
            settingsTab === 'acerca'
              ? 'border-sky-500 text-sky-200 bg-sky-500/10'
              : 'border-transparent text-zinc-400 hover:text-white'
          }`}
        >
          <Heart size={13} /> Acerca de
        </button>
      </div>

      {/* ================= TAB 1: ESTILOS Y PANTALLA (VERTICAL ORDENADO) ================= */}
      {settingsTab === 'estilos' && (
        <div className="flex-1 p-4 space-y-4 overflow-y-auto custom-scrollbar">
          {/* Bloque 1: Animación de entrada y barra inferior (los Ambientes están en Multimedia) */}
          <div className="p-3.5 rounded-xl bg-zinc-900/60 border border-white/[0.07] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <Sparkles size={13} /> Animación &amp; Pantalla
              </span>
              <button
                type="button"
                onClick={() => { resetEstilos(); mostrarAviso('Estilos restablecidos a valores de fábrica.'); }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-[10px] text-zinc-300 transition"
                title="Restablecer todos los estilos por defecto"
              >
                <RefreshCw size={11} /> Restablecer
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <label className="flex flex-col gap-1 text-[11px] text-zinc-400">
                <span className="font-semibold text-zinc-300">Animación de entrada de letra</span>
                <select
                  value={transicion}
                  onChange={(e) => setEstado({ transicion: e.target.value })}
                  className="bg-zinc-800 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-500"
                >
                  {TRANSICIONES_PROYECTOR.map((t) => (
                    <option key={t.id} value={t.id}>{t.label} — {t.desc}</option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={mostrarBarraInferior}
                  onChange={(e) => setEstado({ mostrarBarraInferior: e.target.checked })}
                  className="accent-emerald-500"
                />
                Barra inferior minimalista
              </label>
            </div>
          </div>

          {/* Fila 2: Tipografía, Interlineado y Auto-Fit */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pb-3 border-b border-white/[0.07]">
            <label className="flex flex-col gap-1 text-xs text-zinc-400 uppercase tracking-wider">
              Fuente
              <select
                value={fuente}
                onChange={(e) => setEstado({ fuente: e.target.value })}
                className="bg-zinc-800 border border-zinc-700 rounded-lg p-1.5 text-xs text-white outline-none"
              >
                {FUENTES.map((f) => <option key={f} value={f}>{f.split(',')[0]}</option>)}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input type="checkbox" checked={negrita} onChange={(e) => setEstado({ negrita: e.target.checked })} className="accent-emerald-500" />
              Negrita
            </label>

            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input type="checkbox" checked={mayusculas} onChange={(e) => setEstado({ mayusculas: e.target.checked })} className="accent-emerald-500" />
              Mayúsculas
            </label>

            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input type="checkbox" checked={autoSize} onChange={(e) => setEstado({ autoSize: e.target.checked })} className="accent-emerald-500" />
              Tamaño Automático
            </label>

            {autoSize ? (
              <label className="flex flex-col gap-1 text-xs text-zinc-400 uppercase tracking-wider">
                Tope Auto ({tamanoMaximoAuto || 112}px)
                <input
                  type="range"
                  min={56}
                  max={180}
                  step={4}
                  value={tamanoMaximoAuto || 112}
                  onChange={(e) => setEstado({ tamanoMaximoAuto: Number(e.target.value) })}
                  className="w-32 accent-emerald-500"
                />
              </label>
            ) : (
              <label className="flex flex-col gap-1 text-xs text-zinc-400 uppercase tracking-wider">
                Tamaño Manual ({tamanoLetra || 64}px)
                <input
                  type="range"
                  min={20}
                  max={140}
                  step={2}
                  value={tamanoLetra || 64}
                  onChange={(e) => setEstado({ tamanoLetra: Number(e.target.value) })}
                  className="w-32 accent-emerald-500"
                />
              </label>
            )}

            <label className="flex flex-col gap-1 text-xs text-zinc-400 uppercase tracking-wider">
              Interlineado ({Number(interlineado || 1.18).toFixed(2)})
              <input
                type="range"
                min={1.0}
                max={1.6}
                step={0.04}
                value={interlineado || 1.18}
                onChange={(e) => setEstado({ interlineado: Number(e.target.value) })}
                className="w-28 accent-emerald-500"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-zinc-400 uppercase tracking-wider">
              Color Texto
              <input type="color" value={colorTexto} onChange={(e) => setEstado({ colorTexto: e.target.value })} className="w-9 h-8 rounded cursor-pointer bg-zinc-800 border border-zinc-700" />
            </label>
          </div>

          {/* Fila 3: Sombra, Contorno, Márgenes e Iluminación */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pb-3 border-b border-white/[0.07]">
            <div className="flex items-center gap-2 text-xs text-zinc-400 uppercase tracking-wider">
              <span className="font-bold text-zinc-300">Sombra</span>
              <input type="color" value={colorSombra} onChange={(e) => setEstado({ colorSombra: e.target.value })} className="w-7 h-7 rounded cursor-pointer bg-zinc-800 border border-zinc-700" title="Color de sombra" />
              <label className="flex flex-col text-[10px]">
                Blur ({sombraBlur ?? 22}px)
                <input type="range" min={0} max={48} step={2} value={sombraBlur ?? 22} onChange={(e) => setEstado({ sombraBlur: Number(e.target.value) })} className="w-24 accent-emerald-500" />
              </label>
              <label className="flex flex-col text-[10px]">
                Intensidad ({sombraOpacidad ?? 85}%)
                <input type="range" min={0} max={100} step={5} value={sombraOpacidad ?? 85} onChange={(e) => setEstado({ sombraOpacidad: Number(e.target.value) })} className="w-24 accent-emerald-500" />
              </label>
            </div>

            <div className="flex items-center gap-2 text-xs text-zinc-400 uppercase tracking-wider">
              <span className="font-bold text-zinc-300">Contorno</span>
              <input type="range" min={0} max={4} step={1} value={strokeWidth} onChange={(e) => setEstado({ strokeWidth: Number(e.target.value) })} className="w-20 accent-emerald-500" />
              <span className="normal-case text-zinc-300 tabular-nums">{strokeWidth}px</span>
              <input type="color" value={strokeColor} onChange={(e) => setEstado({ strokeColor: e.target.value })} className="w-7 h-6 rounded cursor-pointer bg-zinc-800 border border-zinc-700" title="Color del contorno" />
            </div>

            <label className="flex flex-col gap-1 text-xs text-zinc-400 uppercase tracking-wider">
              Margen Sup ({paddingSuperior}%)
              <input type="range" min={2} max={20} value={paddingSuperior} onChange={(e) => setEstado({ paddingSuperior: Number(e.target.value) })} className="w-24 accent-emerald-500" />
            </label>

            <label className="flex flex-col gap-1 text-xs text-zinc-400 uppercase tracking-wider">
              Margen Lat ({paddingLateral}%)
              <input type="range" min={2} max={20} value={paddingLateral} onChange={(e) => setEstado({ paddingLateral: Number(e.target.value) })} className="w-24 accent-emerald-500" />
            </label>

            <div className="flex items-center gap-2 text-xs text-zinc-400 uppercase tracking-wider">
              <span className="font-bold text-zinc-300">Brillo</span>
              <input type="range" min={0} max={100} value={iluminacion ?? 100} onChange={(e) => setEstado({ iluminacion: Number(e.target.value) })} className="w-28 accent-emerald-500" />
              <span className="normal-case text-zinc-300 tabular-nums">{iluminacion ?? 100}%</span>
            </div>
          </div>

          {/* Fila 4: Geometría de Pantalla, Alineación y Comportamiento de Ventana */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <div className="flex items-center gap-2 text-xs text-zinc-400 uppercase tracking-wider">
              <span className="font-bold text-zinc-300">Vertical</span>
              <div className="flex rounded-lg overflow-hidden border border-zinc-700">
                {[
                  ['top', 'Arriba'],
                  ['center', 'Centro'],
                  ['bottom', 'Abajo'],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setEstado({ alineacionVertical: val })}
                    className={`px-2.5 py-1 text-xs transition ${
                      alineacionVertical === val ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-zinc-400 uppercase tracking-wider">
              <span className="font-bold text-zinc-300">Horizontal</span>
              <div className="flex rounded-lg overflow-hidden border border-zinc-700">
                {[
                  ['left', 'Izq'],
                  ['center', 'Centro'],
                  ['right', 'Der'],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setEstado({ alineacionHorizontal: val })}
                    className={`px-2.5 py-1 text-xs transition ${
                      alineacionHorizontal === val ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-zinc-400 uppercase tracking-wider">
              <span className="font-bold text-zinc-300 flex items-center gap-1"><Monitor size={12} /> Aspecto</span>
              <div className="flex rounded-lg overflow-hidden border border-zinc-700">
                {[
                  ['auto', 'Auto'],
                  ['16:9', '16:9'],
                  ['4:3', '4:3'],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setEstado({ aspectRatio: val })}
                    className={`px-2.5 py-1 text-xs transition ${
                      (aspectRatio || 'auto') === val ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-zinc-400 uppercase tracking-wider">
              <span className="font-bold text-zinc-300">Sin HDMI</span>
              <div className="flex rounded-lg overflow-hidden border border-zinc-700">
                <button
                  type="button"
                  onClick={() => setEstado({ modoVentanaProyector: 'pip' })}
                  className={`px-2.5 py-1 text-xs transition ${(modoVentanaProyector || 'pip') === 'pip' ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'}`}
                  title="Ventana flotante compacta en la esquina inferior derecha sin tapar la cabina"
                >
                  Mini PiP
                </button>
                <button
                  type="button"
                  onClick={() => setEstado({ modoVentanaProyector: 'ventana' })}
                  className={`px-2.5 py-1 text-xs transition ${modoVentanaProyector === 'ventana' ? 'bg-emerald-600 text-white' : 'bg-zinc-800 text-zinc-400 hover:text-white'}`}
                  title="Ventana amplia centrada"
                >
                  Ventana
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={!!mostrarGuiasSeguras}
                onChange={(e) => setEstado({ mostrarGuiasSeguras: e.target.checked })}
                className="accent-amber-500"
              />
              Guías Área Segura (5% / 10%)
            </label>

            {onChangeUiScale && (
              <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>Escala Interfaz (Cabina)</span>
                  <span className="text-[10px] text-zinc-500">No afecta el proyector</span>
                </div>
                <div className="grid grid-cols-5 rounded-lg overflow-hidden border border-zinc-700">
                  {[
                    ['auto', 'Auto'],
                    ['0.85', '85%'],
                    ['0.9', '90%'],
                    ['0.95', '95%'],
                    ['1', '100%'],
                  ].map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onChangeUiScale(val)}
                      className={`py-1.5 text-[11px] font-semibold transition ${
                        String(uiScale) === val
                          ? 'bg-emerald-600 text-white'
                          : 'bg-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 2: CONTROL REMOTO WIFI & ATRIL (FASE 3 & 4) ================= */}
      {settingsTab === 'remoto' && (
        <div className="flex-1 p-4 overflow-y-auto custom-scrollbar space-y-4">
          {!window.electronAPI?.remote ? (
            <div className="p-4 rounded-xl bg-zinc-800/50 border border-zinc-700 text-xs text-zinc-400">
              El servidor de Control Remoto WiFi requiere la aplicación de escritorio (Electron).
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-4 bg-zinc-800/40 border border-zinc-800 rounded-xl p-4">
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    <Smartphone size={16} className="text-amber-400" />
                    Conexión Móvil / Tablet por WiFi Local (Sin instalar apps)
                  </h4>
                  <p className="text-xs text-zinc-400">
                    Conecta celulares o tablets en la misma red WiFi para controlar diapositivas, ver el Plan de Servicio o usar el Atril con Acordes y Transpositor.
                  </p>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <label className="flex items-center gap-1.5 text-xs text-zinc-400">
                    Puerto:
                    <input
                      type="number"
                      min={1024}
                      max={65535}
                      disabled={remoteStatus?.running}
                      value={portInput}
                      onChange={(e) => setPortInput(e.target.value)}
                      className="w-20 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white disabled:opacity-50"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-zinc-400">
                    <Shield size={13} className="text-emerald-400" /> PIN (opcional):
                    <input
                      type="text"
                      maxLength={6}
                      placeholder="Sin PIN"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                      onBlur={() => { if (remoteStatus?.running) onUpdateRemotePin?.(pinInput); }}
                      className="w-24 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => onToggleRemote?.({ port: Number(portInput) || 3550, pin: pinInput })}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition ${
                      remoteStatus?.running
                        ? 'bg-red-600/90 hover:bg-red-500 text-white'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/20'
                    }`}
                  >
                    {remoteStatus?.running ? 'Detener Servidor WiFi' : 'Activar Control Remoto WiFi'}
                  </button>
                </div>
              </div>

              {remoteStatus?.running && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3.5">
                    {/* QR 1: Control Remoto Operador */}
                    <div className="bg-zinc-800/40 border border-emerald-500/25 rounded-xl p-4 flex flex-col items-center text-center gap-3">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                        🎛️ Control Remoto & Pantalla Completa
                      </span>
                      {remoteStatus.qrRemoteSvg && (
                        <div
                          className="bg-white p-2 rounded-xl shadow-lg"
                          dangerouslySetInnerHTML={{ __html: remoteStatus.qrRemoteSvg }}
                        />
                      )}
                      <div className="w-full flex items-center gap-1.5 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-emerald-200">
                        <span className="truncate flex-1">{remoteStatus.remoteUrl}</span>
                        <button
                          type="button"
                          onClick={() => copyText('remote', remoteStatus.remoteUrl)}
                          className="text-zinc-400 hover:text-white shrink-0"
                          title="Copiar enlace"
                        >
                          {copiedKey === 'remote' ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </div>

                    {/* QR 2: Atril de Músicos / Stage Display */}
                    <div className="bg-zinc-800/40 border border-amber-500/25 rounded-xl p-4 flex flex-col items-center text-center gap-3">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                        🎸 Atril / Músicos (Acordes Fullscreen)
                      </span>
                      {remoteStatus.qrStageSvg && (
                        <div
                          className="bg-white p-2 rounded-xl shadow-lg"
                          dangerouslySetInnerHTML={{ __html: remoteStatus.qrStageSvg }}
                        />
                      )}
                      <div className="w-full flex items-center gap-1.5 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-amber-200">
                        <span className="truncate flex-1">{remoteStatus.stageUrl}</span>
                        <button
                          type="button"
                          onClick={() => copyText('stage', remoteStatus.stageUrl)}
                          className="text-zinc-400 hover:text-white shrink-0"
                          title="Copiar enlace"
                        >
                          {copiedKey === 'stage' ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </div>

                    {/* QR 3: Portal del Pastor (Mensajes + Biblia -> Orden del Servicio) */}
                    <div className="bg-zinc-800/40 border border-sky-500/25 rounded-xl p-4 flex flex-col items-center text-center gap-3">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                        📖 Portal del Pastor (Mensajes y Biblia)
                      </span>
                      {remoteStatus.qrPastorSvg && (
                        <div
                          className="bg-white p-2 rounded-xl shadow-lg"
                          dangerouslySetInnerHTML={{ __html: remoteStatus.qrPastorSvg }}
                        />
                      )}
                      <div className="w-full flex items-center gap-1.5 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-sky-200">
                        <span className="truncate flex-1">{remoteStatus.pastorUrl}</span>
                        <button
                          type="button"
                          onClick={() => copyText('pastor', remoteStatus.pastorUrl)}
                          className="text-zinc-400 hover:text-white shrink-0"
                          title="Copiar enlace del Portal del Pastor"
                        >
                          {copiedKey === 'pastor' ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                        </button>
                      </div>
                    </div>

                    {/* Enlace 4: Salida Transparente OBS / ManyCam / Zoom (/stream-overlay) */}
                    {remoteStatus.streamOverlayUrl && (
                      <div className="bg-zinc-800/40 border border-indigo-500/25 rounded-xl p-3.5 flex flex-col gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
                          🎥 Transmisión Transparente (OBS / ManyCam / Zoom)
                        </span>
                        <p className="text-[11px] text-zinc-400 leading-snug">
                          Agrégala como <strong className="text-zinc-200">Browser Source (1920×1080)</strong> para proyectar subtítulos transparentes sobre tus cámaras.
                        </p>
                        <div className="w-full flex items-center gap-1.5 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-indigo-200">
                          <span className="truncate flex-1">{remoteStatus.streamOverlayUrl}</span>
                          <button
                            type="button"
                            onClick={() => copyText('overlay', remoteStatus.streamOverlayUrl)}
                            className="text-zinc-400 hover:text-white shrink-0"
                            title="Copiar enlace /stream-overlay"
                          >
                            {copiedKey === 'overlay' ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Dispositivos conectados en tiempo real */}
                  <div className="bg-zinc-800/40 border border-zinc-800 rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                        Dispositivos Conectados en Vivo
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-bold">
                        {(remoteStatus.clients || []).length}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 max-h-40 overflow-y-auto custom-scrollbar">
                      {(remoteStatus.clients || []).length === 0 ? (
                        <div className="col-span-full text-xs text-zinc-500 italic py-4 text-center">
                          Escanea cualquiera de los 3 códigos QR con un celular, tablet o laptop conectado al mismo WiFi.
                        </div>
                      ) : (
                        (remoteStatus.clients || []).map((c) => (
                          <div key={c.id} className="bg-zinc-900/80 border border-zinc-800 rounded-lg px-3 py-2 flex items-center justify-between text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-zinc-200 truncate">{c.device}</div>
                              <div className="text-[10px] text-zinc-500">{c.role} · {c.ip}</div>
                            </div>
                            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                          </div>
                        ))
                      )}
                    </div>
                    {remoteStatus.pin && (
                      <div className="text-[11px] text-emerald-300/90 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-2.5 py-1.5">
                        🔒 PIN activo: <span className="font-mono font-bold">{remoteStatus.pin}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ================= TAB 3: ACERCA DE, MÁS INFORMACIÓN & RESPALDOS ================= */}
      {settingsTab === 'acerca' && (
        <div className="flex-1 p-4 overflow-y-auto custom-scrollbar space-y-4">
          <div className="bg-emerald-500/[0.06] border border-emerald-500/30 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles size={15} className="text-emerald-300" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-200">
                  Licencia Vision Pro
                </h3>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  proActive
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                }`}
              >
                {proActive ? 'Pro Activo' : 'Plan Gratis'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Pega el código de licencia de tu iglesia para activar IA Cloud rápida y resúmenes automáticos. El servidor proxy ya viene configurado automáticamente.
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                value={proLicenseInput}
                onChange={(e) => setProLicenseInput(e.target.value)}
                placeholder="Código de licencia Pro..."
                className="flex-1 h-9 bg-zinc-950/80 border border-zinc-700 rounded-lg px-3 text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => {
                  const saved = setProLicenseToken(proLicenseInput);
                  setProActive(Boolean(saved));
                  mostrarAviso(saved ? 'Licencia Vision Pro guardada.' : 'Licencia Vision Pro removida.');
                }}
                className="px-3 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shrink-0"
              >
                Activar
              </button>
              {proActive && (
                <button
                  type="button"
                  onClick={() => {
                    clearProLicenseToken();
                    setProLicenseInput('');
                    setProActive(false);
                    mostrarAviso('Licencia Vision Pro desactivada.');
                  }}
                  className="px-2.5 h-9 rounded-lg bg-white/[0.06] hover:bg-red-500/20 text-zinc-300 hover:text-red-200 text-xs font-semibold transition shrink-0"
                >
                  Quitar
                </button>
              )}
            </div>
          </div>

          <div className="bg-zinc-800/40 border border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 flex items-center justify-center shrink-0">
                <img
                  src="./icon.png"
                  alt="Vision ICLVD"
                  className="w-full h-full object-contain drop-shadow-[0_4px_14px_rgba(245,158,11,0.28)]"
                />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-zinc-100">Vision ICLVD</h3>
                <p className="text-xs text-zinc-400">
                  v{versionApp || '1.0.3'} · Software de proyección ministerial, 100% offline y gratuito
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-800/80">
              <button
                onClick={() => abrirEnlaceExterno(WHATSAPP_COMMUNITY_URL)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold transition"
              >
                <Users size={13} /> Comunidad WhatsApp <ExternalLink size={11} />
              </button>
              <button
                onClick={() => abrirEnlaceExterno(WEBSITE_URL)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-700/80 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition"
              >
                <Globe size={13} className="text-sky-400" /> Sitio Oficial
              </button>
              <button
                onClick={() => abrirEnlaceExterno(`${WEBSITE_URL}#cursos`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-700/80 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition"
              >
                <Sparkles size={13} className="text-amber-400" /> Mini Cursos
              </button>
              {onOpenOnboarding && (
                <button
                  onClick={() => {
                    onClose?.();
                    onOpenOnboarding();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-700/80 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition"
                >
                  <HelpCircle size={13} className="text-emerald-300" /> Guía de Bienvenida
                </button>
              )}
            </div>
          </div>

          {/* Más Información: Historia, Desarrollador, Objetivo y Bendición */}
          <div className="bg-zinc-800/40 border border-zinc-800 rounded-xl p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <BookOpen size={16} className="text-amber-400" />
              <h4 className="text-sm font-bold text-zinc-100">Más Información · Origen y Propósito Ministerial</h4>
            </div>

            <div className="grid grid-cols-1 gap-2.5 text-xs leading-relaxed">
              <div className="p-3.5 rounded-xl bg-zinc-900/50 border border-white/[0.06] space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">Quién lo desarrolló</div>
                <p className="text-zinc-300">
                  Creado y mantenido de forma independiente por <strong className="text-white">Guiffor Diaz</strong> como una ofrenda de servicio técnico para la edificación del Cuerpo de Cristo.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-900/50 border border-white/[0.06] space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">Cómo inició</div>
                <p className="text-zinc-300">
                  Nació dentro de la cabina de proyección al vivir de primera mano las dificultades de buscar alabanzas, versículos y citas de los mensajes con rapidez, orden y sin depender de Internet.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-900/50 border border-white/[0.06] space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-sky-300">El objetivo</div>
                <p className="text-zinc-300">
                  Eliminar la barrera de programas complejos, licencias por pantalla y suscripciones mensuales, entregando una suite completa, intuitiva y 100% gratuita en español.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-900/50 border border-white/[0.06] space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-rose-300">Nuestro fin y deseo</div>
                <p className="text-zinc-300">
                  Que este software sea de <strong className="text-white">gran bendición para cada iglesia —grande o pequeña—</strong> que lo utilice, permitiendo que la Palabra, los Mensajes y las alabanzas se proyecten con excelencia y reverencia.
                </p>
              </div>
            </div>
          </div>

          {/* Estado de la Base de Mensajes */}
          {window.electronAPI?.mensajes?.status && (
            <div className="bg-zinc-800/40 border border-zinc-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Database size={16} className="text-emerald-400" />
                <h4 className="text-sm font-bold text-zinc-100">Base de Datos de Mensajes (SQLite FTS5)</h4>
              </div>
              <p className="text-xs text-zinc-400">
                Estado:{' '}
                {dbStatus?.exists ? (
                  <span className="text-emerald-300 font-semibold">Conectada ({dbStatus.sizeMB} MB)</span>
                ) : (
                  <span className="text-amber-300 font-semibold">No encontrada en disco</span>
                )}
              </p>
              <button
                onClick={async () => {
                  const r = await window.electronAPI?.mensajes?.importDb?.();
                  if (r && r.error) mostrarAviso('Error al importar mensajes.db: ' + r.error);
                  else if (r && r.ok) {
                    mostrarAviso('Base de mensajes importada correctamente.');
                    const st = await window.electronAPI.mensajes.status();
                    setDbStatus(st);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white text-xs font-semibold transition"
              >
                <Database size={14} /> Importar / Actualizar mensajes.db
              </button>
            </div>
          )}

          <div className="bg-zinc-800/40 border border-zinc-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RotateCcw size={16} className="text-emerald-400" />
                <h4 className="text-sm font-bold text-zinc-100">Actualizaciones Automáticas</h4>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-300 uppercase tracking-wider">
                Aviso automático activo
              </span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Versión instalada: <span className="font-mono text-zinc-200 font-semibold">v{versionApp || '1.0.3'}</span> ·
              El sistema verifica automáticamente al iniciar, cada 15 minutos y al reconectar WiFi, mostrándote las novedades antes de instalar.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={async () => {
                  const r = await window.electronAPI?.checkForUpdates?.();
                  if (r && r.error) mostrarAviso(r.error);
                  else if (r && r.available) mostrarAviso(`Nueva versión v${r.version} encontrada. Abriendo novedades...`);
                  else mostrarAviso(`Ya tienes la última versión instalada (v${r?.currentVersion || versionApp || '1.0.3'}).`);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white text-xs font-semibold transition"
              >
                <RotateCcw size={14} /> Comprobar ahora
              </button>
              {onOpenWhatsNew && (
                <button
                  onClick={onOpenWhatsNew}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold transition"
                >
                  <Sparkles size={14} /> Ver novedades de esta versión
                </button>
              )}
            </div>
          </div>

          <div className="bg-zinc-800/40 border border-zinc-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <FolderOpen size={16} className="text-blue-400" />
              <h4 className="text-sm font-bold text-zinc-100">Respaldos</h4>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Exporta o restaura canciones e imágenes, o abre la carpeta de datos para respaldos manuales.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={async () => {
                  const r = await window.electronAPI?.exportBackup?.();
                  if (r && r.error) mostrarAviso('Error al exportar: ' + r.error);
                  else if (r && r.filePath) mostrarAviso('Respaldo exportado correctamente.');
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white text-xs font-semibold transition"
              >
                <FolderOpen size={14} /> Exportar Respaldo (.zip)
              </button>
              <button
                onClick={async () => {
                  const r = await window.electronAPI?.importBackup?.();
                  if (r && r.error) mostrarAviso('Error al restaurar: ' + r.error);
                  else if (r && !r.canceled) mostrarAviso('Respaldo restaurado correctamente.');
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white text-xs font-semibold transition"
              >
                <FolderOpen size={14} /> Restaurar Respaldo (.zip)
              </button>
              <button
                onClick={() => window.electronAPI?.openDataFolder?.()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white text-xs font-semibold transition"
              >
                <FolderOpen size={14} /> Abrir carpeta de datos
              </button>
            </div>
          </div>

          <div className="bg-zinc-800/40 border border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Heart size={16} className="text-rose-400" />
              <h4 className="text-sm font-bold text-zinc-100">Apoyar este Proyecto</h4>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Si esta herramienta ha sido de bendición para tu congregación y deseas apoyar su mantenimiento y nuevas funciones, puedes realizar una ofrenda o donación voluntaria.
            </p>
            <button
              onClick={() => abrirEnlaceExterno(PAYPAL_URL)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0070ba] hover:bg-[#005ea6] text-white text-xs font-semibold transition"
            >
              Colaborar vía PayPal <ExternalLink size={14} />
            </button>

            <div className="border border-zinc-800 rounded-xl overflow-hidden">
              <button
                onClick={() => setMostrarDatosBancarios(!mostrarDatosBancarios)}
                className="w-full flex items-center justify-between px-4 py-3 text-xs font-semibold text-zinc-200 hover:bg-zinc-800/60 transition"
              >
                <span className="inline-flex items-center gap-2"><QrCode size={15} /> Transferencia Bancaria / Código QR</span>
                <ChevronRight size={15} className={`transition-transform ${mostrarDatosBancarios ? 'rotate-90' : ''}`} />
              </button>
              {mostrarDatosBancarios && (
                <div className="px-4 py-4 border-t border-zinc-800 text-xs text-zinc-400 space-y-2">
                  <p className="text-zinc-300 font-semibold">Datos de cuenta (reservado):</p>
                  <p>Banco: [Nombre del banco]</p>
                  <p>Cuenta: [Número de cuenta]</p>
                  <p>Titular: [Nombre del titular]</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
