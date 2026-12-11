import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, Search, Beaker, Calendar, User, Tag, ChevronUp, ClipboardCheck, Keyboard, Scan, RefreshCw, X, Sliders } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { API_BASE_URL } from '../config';
import DetalleFormula from '../components/DetalleFormula';
import { getSocket, joinClientRoom } from '../services/socket';
import { useNixDevice } from '../hooks/useNixDevice';
import EscaneoQC from '../components/EscaneoQC';
import { deltaE2000 } from '../services/NixBluetoothService';

function labToHex(l: number, a: number, b: number): string {
  const y = (l + 16) / 116;
  const x = a / 500 + y;
  const z = y - b / 200;
  const x3 = x * x * x, y3 = y * y * y, z3 = z * z * z;
  const xr = x3 > 0.008856 ? x3 : (x - 16 / 116) / 7.787;
  const yr = y3 > 0.008856 ? y3 : (y - 16 / 116) / 7.787;
  const zr = z3 > 0.008856 ? z3 : (z - 16 / 116) / 7.787;
  const rl = xr * 3.2406 + yr * -1.5372 + zr * -0.4986;
  const gl = xr * -0.9689 + yr * 1.8758 + zr * 0.0415;
  const bl = xr * 0.0557 + yr * -0.2040 + zr * 1.0570;
  const gamma = (c: number) => Math.round(Math.max(0, Math.min(255, ((c > 0.0031308 ? 1.055 * Math.pow(c, 1 / 2.4) - 0.055 : 12.92 * c)) * 255)));
  return `#${gamma(rl).toString(16).padStart(2, '0')}${gamma(gl).toString(16).padStart(2, '0')}${gamma(bl).toString(16).padStart(2, '0')}`;
}

function labToRgb(l: number, a: number, b: number): { r: number; g: number; b: number } {
  const fy = (l + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;
  const fx3 = fx * fx * fx, fy3 = fy * fy * fy, fz3 = fz * fz * fz;
  const xr = fx3 > 0.008856 ? fx3 : (fx - 16 / 116) / 7.787;
  const yr = fy3 > 0.008856 ? fy3 : (fy - 16 / 116) / 7.787;
  const zr = fz3 > 0.008856 ? fz3 : (fz - 16 / 116) / 7.787;
  const rl = xr * 3.2406 + yr * -1.5372 + zr * -0.4986;
  const gl = xr * -0.9689 + yr * 1.8758 + zr * 0.0415;
  const bl = xr * 0.0557 + yr * -0.2040 + zr * 1.0570;
  const gamma = (c: number) =>
    Math.max(0, Math.min(255, Math.round((c > 0.0031308 ? 1.055 * Math.pow(c, 1 / 2.4) - 0.055 : 12.92 * c) * 255)));
  return { r: gamma(rl), g: gamma(gl), b: gamma(bl) };
}

function rgbToLab(r: number, g: number, b: number): { l: number; a: number; b: number } {
  const invGamma = (v: number) => {
    const s = v / 255;
    return s > 0.04045 ? Math.pow((s + 0.055) / 1.055, 2.4) : s / 12.92;
  };
  const rl = invGamma(r), gl = invGamma(g), bl = invGamma(b);
  const xr = rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375;
  const yr = rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750;
  const zr = rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041;
  const toF = (v: number) => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
  const fx = toF(xr), fy = toF(yr), fz = toF(zr);
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

const getFormulaColor = (f: any) => {
  const l = f.LO !== undefined && f.LO !== null ? f.LO : f.L;
  const a = f.AO !== undefined && f.AO !== null ? f.AO : f.A;
  const b = f.BO !== undefined && f.BO !== null ? f.BO : f.B;
  if (l === undefined || l === null || l === '') return '#1e293b';
  return labToHex(parseFloat(String(l)), parseFloat(String(a || '0')), parseFloat(String(b || '0')));
};

const isPatternValid = (formula: any): boolean => {
  if (formula.LO == null || formula.LO === '') return false;
  const lo = parseFloat(formula.LO);
  const ao = formula.AO != null && formula.AO !== '' ? parseFloat(formula.AO) : 0;
  const bo = formula.BO != null && formula.BO !== '' ? parseFloat(formula.BO) : 0;
  if (isNaN(lo)) return false;
  // Excluir si todos los parámetros son 0 (LO=0, AO=0, BO=0)
  if (lo === 0 && ao === 0 && bo === 0) return false;
  return true;
};

interface FormulasProps {
  email: string | null | undefined;
  onLogout: () => void;
}

const FORMULAS_STATE_KEY = 'formulas_view_state';

function loadSavedFormulasState() {
  try {
    const raw = sessionStorage.getItem(FORMULAS_STATE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export default function Formulas({ email, onLogout }: FormulasProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { isConnected, measure, isMeasuring } = useNixDevice();
  const [showEscaneoModal, setShowEscaneoModal] = useState(false);

  const savedState = useRef(loadSavedFormulasState()).current;

  const [inputMode, setInputMode] = useState<'manual' | 'device'>(savedState?.inputMode ?? 'manual');
  const [showManualSearch, setShowManualSearch] = useState<boolean>(savedState?.showManualSearch ?? false);
  const [deviceLab, setDeviceLab] = useState<{ l: number; a: number; b: number } | null>(savedState?.deviceLab ?? null);
  const [maxResults, setMaxResults] = useState<number>(savedState?.maxResults ?? 10);

  // Manual search state
  const [codeSearch, setCodeSearch] = useState<string>(savedState?.codeSearch ?? '');
  const [formulaNameSearch, setFormulaNameSearch] = useState<string>(savedState?.formulaNameSearch ?? '');
  const [loteSearch, setLoteSearch] = useState<string>(savedState?.loteSearch ?? '');
  const [clientSearchText, setClientSearchText] = useState<string>(savedState?.clientSearchText ?? '');
  const [selectedClient, setSelectedClient] = useState<{ CODIGO: number; NOMBRE: string } | null>(savedState?.selectedClient ?? null);
  const [clientSuggestions, setClientSuggestions] = useState<{ CODIGO: number; NOMBRE: string }[]>([]);
  const [showClientDropdown, setShowClientDropdown] = useState(false);
  const [isSearchingClients, setIsSearchingClients] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const loteInputRef = useRef<HTMLInputElement>(null);
  const clientInputRef = useRef<HTMLInputElement>(null);
  const lInputRef = useRef<HTMLInputElement>(null);

  const [patronL, setPatronL] = useState<string>(savedState?.patronL ?? '');
  const [patronA, setPatronA] = useState<string>(savedState?.patronA ?? '');
  const [patronB, setPatronB] = useState<string>(savedState?.patronB ?? '');
  const [patronRed, setPatronRed] = useState<string>(savedState?.patronRed ?? '');
  const [patronGreen, setPatronGreen] = useState<string>(savedState?.patronGreen ?? '');
  const [patronBlue, setPatronBlue] = useState<string>(savedState?.patronBlue ?? '');
  const labRef = useRef({ l: savedState?.patronL ?? '', a: savedState?.patronA ?? '', b: savedState?.patronB ?? '' });
  const rgbRef = useRef({ r: savedState?.patronRed ?? '', g: savedState?.patronGreen ?? '', b: savedState?.patronBlue ?? '' });
  const [manualSearchParams, setManualSearchParams] = useState<{
    code: string;
    name: string;
    lote: string;
    clientName: string;
    lab: { l: number; a: number; b: number } | null;
  } | null>(savedState?.manualSearchParams ?? null);

  const [formulas, setFormulas] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState<'FECHA' | 'NOMBREFORMULA'>(savedState?.sortBy ?? 'FECHA');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [selectedFormula, setSelectedFormula] = useState<any>(null);
  const [showDetail, setShowDetail] = useState(false);
  const [detailInitialTab, setDetailInitialTab] = useState<'mezcla' | 'lab' | 'procesos' | 'obs' | 'fichatecnica' | 'fichaseguridad'>('mezcla');
  const [reloadTrigger, setReloadTrigger] = useState(0);

  // Persistir estado de búsqueda y tabs para restaurar al volver de QC u otras vistas
  useEffect(() => {
    try {
      sessionStorage.setItem(FORMULAS_STATE_KEY, JSON.stringify({
        inputMode,
        showManualSearch,
        deviceLab,
        maxResults,
        codeSearch,
        formulaNameSearch,
        loteSearch,
        clientSearchText,
        selectedClient,
        patronL,
        patronA,
        patronB,
        patronRed,
        patronGreen,
        patronBlue,
        manualSearchParams,
        sortBy,
      }));
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, [
    inputMode,
    showManualSearch,
    deviceLab,
    maxResults,
    codeSearch,
    formulaNameSearch,
    loteSearch,
    clientSearchText,
    selectedClient,
    patronL,
    patronA,
    patronB,
    patronRed,
    patronGreen,
    patronBlue,
    manualSearchParams,
    sortBy,
  ]);

  // Manejar retorno desde Control de Calidad u otras vistas con detalle de fórmula abierto
  useEffect(() => {
    const state = location.state as { openDetail?: boolean; formula?: any; initialTab?: any } | null;
    if (state?.openDetail && state?.formula) {
      setSelectedFormula(state.formula);
      if (state.initialTab) {
        setDetailInitialTab(state.initialTab);
      }
      setShowDetail(true);
      // Limpiar state del historial para que un reload o navegación limpia no lo reabra inesperadamente
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  // Client autocomplete search
  useEffect(() => {
    const query = clientSearchText.trim();
    if (query.length < 3 || (selectedClient && (selectedClient.NOMBRE || '').trim() === query)) {
      setClientSuggestions([]);
      if (query.length < 3) setShowClientDropdown(false);
      return;
    }
    const timer = setTimeout(async () => {
      setIsSearchingClients(true);
      try {
        const token = localStorage.getItem('token');
        const res = await fetch(`${API_BASE_URL}/api/clientes?q=${encodeURIComponent(query)}&limit=15`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setClientSuggestions(Array.isArray(data) ? data : []);
          setShowClientDropdown(true);
        }
      } catch (err) {
        console.error('Error searching clients:', err);
      } finally {
        setIsSearchingClients(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [clientSearchText, selectedClient]);

  const handleLabChange = (field: string, value: string) => {
    if (field === 'L*') { setPatronL(value); labRef.current.l = value; }
    else if (field === 'a*') { setPatronA(value); labRef.current.a = value; }
    else { setPatronB(value); labRef.current.b = value; }
    const l = parseFloat(labRef.current.l);
    const a = parseFloat(labRef.current.a);
    const b = parseFloat(labRef.current.b);
    if (!isNaN(l) && !isNaN(a) && !isNaN(b)) {
      const c = labToRgb(l, a, b);
      setPatronRed(c.r.toString());
      setPatronGreen(c.g.toString());
      setPatronBlue(c.b.toString());
      rgbRef.current = { r: c.r.toString(), g: c.g.toString(), b: c.b.toString() };
    }
  };

  const handleRgbChange = (field: string, value: string) => {
    if (field === 'R') { setPatronRed(value); rgbRef.current.r = value; }
    else if (field === 'G') { setPatronGreen(value); rgbRef.current.g = value; }
    else { setPatronBlue(value); rgbRef.current.b = value; }
    const r = parseInt(rgbRef.current.r);
    const g = parseInt(rgbRef.current.g);
    const b = parseInt(rgbRef.current.b);
    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
      const lab = rgbToLab(r, g, b);
      setPatronL(lab.l.toFixed(2));
      setPatronA(lab.a.toFixed(2));
      setPatronB(lab.b.toFixed(2));
      labRef.current = { l: lab.l.toFixed(2), a: lab.a.toFixed(2), b: lab.b.toFixed(2) };
    }
  };

  const handleManualSearch = () => {
    const l = parseFloat(patronL);
    const a = parseFloat(patronA);
    const b = parseFloat(patronB);
    const hasLab = !isNaN(l) && !isNaN(a) && !isNaN(b);
    setManualSearchParams({
      code: codeSearch.trim(),
      name: formulaNameSearch.trim(),
      lote: loteSearch.trim(),
      clientName: (selectedClient?.NOMBRE || clientSearchText).trim(),
      lab: hasLab ? { l, a, b } : null,
    });
  };

  const handleDeviceCapture = () => {
    setShowEscaneoModal(true);
  };

  const handleEscaneoConfirm = (result: { l: number; a: number; b: number; hex: string; name: string }) => {
    setShowEscaneoModal(false);
    setDeviceLab({
      l: parseFloat(result.l.toFixed(2)),
      a: parseFloat(result.a.toFixed(2)),
      b: parseFloat(result.b.toFixed(2)),
    });
  };

  useEffect(() => {
    const state = location.state as any;
    if (isConnected && (state?.autoRead || state?.escaneoMode)) {
      navigate('.', { replace: true, state: { ...state, autoRead: undefined, escaneoMode: undefined } });
      setInputMode('device');
      setShowManualSearch(false);
      setTimeout(() => setShowEscaneoModal(true), 200);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, location.state, navigate]);

  const observer = useRef<IntersectionObserver | null>(null);
  const lastFormulaElementRef = useCallback((node: any) => {
    if (loading || loadingMore) return;
    if (observer.current) observer.current.disconnect();
    observer.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && hasMore) {
        setPage(prevPage => prevPage + 1);
      }
    });
    if (node) observer.current.observe(node);
  }, [loading, loadingMore, hasMore]);

  useEffect(() => {
    setFormulas([]);
    setPage(1);
    setHasMore(true);
  }, [manualSearchParams, sortBy, inputMode, deviceLab, maxResults]);

  useEffect(() => {
    const abortController = new AbortController();

    const fetchFormulas = async () => {
      const token = localStorage.getItem('token');
      if (page === 1) setLoading(true);
      else setLoadingMore(true);

      try {
        const userDataStr = localStorage.getItem('userData');
        const userData = userDataStr ? JSON.parse(userDataStr) : null;

        const activeLab = inputMode === 'device' ? deviceLab : manualSearchParams?.lab ?? null;
        const isLabSearch = activeLab !== null;
        const activeCode = inputMode === 'manual' ? (manualSearchParams?.code ?? '') : codeSearch.trim();
        const activeName = inputMode === 'manual' ? (manualSearchParams?.name ?? '') : formulaNameSearch.trim();
        const activeLote = inputMode === 'manual' ? (manualSearchParams?.lote ?? '') : loteSearch.trim();
        const activeClient = inputMode === 'manual' ? (manualSearchParams?.clientName ?? '') : (selectedClient?.NOMBRE || clientSearchText).trim();
        const activeClientId = selectedClient?.CODIGO ?? null;
        const hasTextFilters = Boolean(activeCode || activeName || activeLote || activeClient);
        const qParam = activeName || activeCode || activeLote || activeClient || '';
        const clientIdQuery = activeClientId ? `&clientId=${activeClientId}` : '';

        const url = isLabSearch || hasTextFilters
          ? `${API_BASE_URL}/api/formulas?page=1&limit=500&q=${encodeURIComponent(qParam)}&sortBy=${sortBy}${clientIdQuery}`
          : `${API_BASE_URL}/api/formulas?page=${page}&limit=${maxResults}&q=&sortBy=${sortBy}${clientIdQuery}`;

        console.log(`[FORMULAS] Solicitando página ${page} | sortBy=${sortBy} | url=${url}`);

        const headers: any = { 'Authorization': `Bearer ${token}` };
        if (userData?.idcliente) {
          headers['x-client-id'] = userData.idcliente.toString();
        }

        const response = await fetch(
          url,
          {
            headers,
            signal: abortController.signal
          }
        );

        if (!response.ok) {
          const errorData = await response.json();
          console.error('[FRONTEND] Server responded with error:', errorData);
          if (response.status === 401 || response.status === 403) {
            onLogout();
          }
          throw new Error('Error al obtener fórmulas');
        }

        const data = await response.json();
        let validData = Array.isArray(data) ? data : [];

        if (hasTextFilters) {
          validData = validData.filter((f: any) => {
            if (activeCode && !String(f.CODIGO ?? '').toLowerCase().includes(activeCode.toLowerCase())) return false;
            if (activeName && !String(f.NOMBREFORMULA ?? '').toLowerCase().includes(activeName.toLowerCase())) return false;
            if (activeLote && !String(f.LOTE ?? '').toLowerCase().includes(activeLote.toLowerCase())) return false;
            if (activeClient && !String(f.NOMBRECLI ?? f.CLIENTE ?? '').toLowerCase().includes(activeClient.toLowerCase())) return false;
            return true;
          });
        }

        if (isLabSearch && activeLab) {
          console.log('[FORMULAS LAB SEARCH] Inicio de cálculo', {
            patron: activeLab,
            totalRecibidas: validData.length,
            maxResults,
          });

          const excluded: any[] = [];
          const scored = validData
            .map((f: any) => {
              const pickLabVal = (primary: any, fallback: any) =>
                primary !== undefined && primary !== null && primary !== '' && primary !== '0'
                  ? primary
                  : fallback;
              const fl = pickLabVal(f.L, f.LO);
              const fa = pickLabVal(f.A, f.AO);
              const fb = pickLabVal(f.B, f.BO);
              if (fl === undefined || fl === null || fl === '') {
                excluded.push({
                  id: f.ID ?? f.IDFORMULA,
                  nombre: f.NOMBREFORMULA,
                  L: f.L,
                  LO: f.LO,
                  motivo: 'Sin valor L/LO válido',
                });
                return null;
              }
              const numL = parseFloat(String(fl));
              const numA = parseFloat(String(fa ?? 0));
              const numB = parseFloat(String(fb ?? 0));
              const de = deltaE2000(
                activeLab.l,
                activeLab.a,
                activeLab.b,
                numL,
                numA,
                numB
              );
              return { ...f, _deltaE: de, _usedLab: { l: numL, a: numA, b: numB } };
            })
            .filter(Boolean)
            .sort((a: any, b: any) => a._deltaE - b._deltaE);

          const topResults = scored.slice(0, maxResults);

          console.log(`[FORMULAS LAB SEARCH] Excluidas: ${excluded.length}`, excluded.slice(0, 20));
          console.log(
            `[FORMULAS LAB SEARCH] Incluidas (top ${topResults.length} de ${scored.length}):`,
            topResults.map((f: any) => ({
              id: f.ID ?? f.IDFORMULA,
              nombre: f.NOMBREFORMULA,
              lote: f.LOTE,
              LAB_formula: { L: f.L, A: f.A, B: f.B },
              LO_AO_BO: { LO: f.LO, AO: f.AO, BO: f.BO },
              usadoParaCalculo: f._usedLab,
              deltaE2000: Number(f._deltaE.toFixed(4)),
            }))
          );

          setFormulas(topResults);
          setHasMore(false);
        } else if (hasTextFilters) {
          setFormulas(validData.slice(0, maxResults));
          setHasMore(false);
        } else {
          if (page === 1) {
            setFormulas(validData);
          } else {
            setFormulas(prev => [...prev, ...validData]);
          }
          setHasMore(data.length === maxResults);
        }
      } catch (error: any) {
        if (error.name === 'AbortError') return;
        console.error('Fetch Error (Formulas):', error);
      } finally {
        if (!abortController.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    };

    fetchFormulas();
    return () => abortController.abort();
  }, [page, manualSearchParams, sortBy, reloadTrigger, inputMode, deviceLab, maxResults]);

  useEffect(() => {
    const handleScroll = () => {
      setShowScrollTop(window.scrollY > 400);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Escuchar notificaciones de actualización en tiempo real vía Socket.io
  useEffect(() => {
    const socket = getSocket();
    const userDataStr = localStorage.getItem('userData');
    let idCliente: any = null;
    if (userDataStr) {
      try {
        const u = JSON.parse(userDataStr);
        idCliente = u?.idcliente;
        if (idCliente) {
          joinClientRoom(idCliente);
        }
      } catch (err) {
        console.error('[Socket] Error al leer idcliente:', err);
      }
    }

    const handleRefresh = (payload: any) => {
      console.log('[Socket] Evento refresh-formulas recibido:', payload);
      console.log("socket refresco", payload?.idCliente, idCliente);
      if (!payload?.idCliente || !idCliente || String(payload.idCliente) === String(idCliente)) {
        setFormulas([]);
        setHasMore(true);
        setPage(1);
        setReloadTrigger(prev => prev + 1);
      }
    };

    socket.on('refresh-formulas', handleRefresh);

    return () => {
      socket.off('refresh-formulas', handleRefresh);
    };
  }, []);

  const handleFormulaClick = (formula: any) => {
    setSelectedFormula(formula);
    setDetailInitialTab('mezcla');
    setShowDetail(true);
  };

  const handleQualityControl = (e: React.MouseEvent, formula: any) => {
    e.stopPropagation();

    if (inputMode === 'device' && deviceLab) {
      const stdL = deviceLab.l;
      const stdA = deviceLab.a;
      const stdB = deviceLab.b;

      const rawSmpL = formula.L != null && formula.L !== '' ? parseFloat(formula.L) : parseFloat(formula.LO);
      const rawSmpA = formula.A != null && formula.A !== '' ? parseFloat(formula.A) : parseFloat(formula.AO);
      const rawSmpB = formula.B != null && formula.B !== '' ? parseFloat(formula.B) : parseFloat(formula.BO);

      const smpL = !isNaN(rawSmpL) ? rawSmpL : 0;
      const smpA = !isNaN(rawSmpA) ? rawSmpA : 0;
      const smpB = !isNaN(rawSmpB) ? rawSmpB : 0;

      const payloadNav = {
        standardFromFormula: {
          l: stdL,
          a: stdA,
          b: stdB,
          name: 'Lectura del dispositivo',
        },
        sampleFromQC: {
          l: smpL,
          a: smpA,
          b: smpB,
          hex: labToHex(smpL, smpA, smpB),
          name: formula.LOTE
            ? `${formula.NOMBREFORMULA} - Lote ${formula.LOTE}`
            : (formula.NOMBREFORMULA || 'Muestra'),
        },
        idFormula: formula.IDFORMULA || formula.ID ? String(formula.IDFORMULA || formula.ID) : undefined,
        lote: formula.LOTE ? String(formula.LOTE) : undefined,
        formulaName: formula.NOMBREFORMULA || undefined,
        returnTo: '/formulas',
        sourceFrom: 'formulas',
      };

      navigate('/quality-control', {
        state: payloadNav,
      });
      return;
    }

    // Patrón: valores de referencia originales de la fórmula (LO, AO, BO)
    let stdL = formula.LO != null && formula.LO !== '' ? parseFloat(formula.LO) : NaN;
    let stdA = formula.AO != null && formula.AO !== '' ? parseFloat(formula.AO) : NaN;
    let stdB = formula.BO != null && formula.BO !== '' ? parseFloat(formula.BO) : NaN;

    // Muestra (Fórmula medida): valores de la medición (L, A, B)
    let smpL = formula.L != null && formula.L !== '' ? parseFloat(formula.L) : NaN;
    let smpA = formula.A != null && formula.A !== '' ? parseFloat(formula.A) : NaN;
    let smpB = formula.B != null && formula.B !== '' ? parseFloat(formula.B) : NaN;

    // Deltas de la fórmula (Fórmula - Patrón = L - LO)
    const hasDeltaL = formula.DELTAL != null && formula.DELTAL !== '';
    const hasDeltaA = formula.DELTAA != null && formula.DELTAA !== '';
    const hasDeltaB = formula.DELTAB != null && formula.DELTAB !== '';

    const dL = hasDeltaL
      ? parseFloat(formula.DELTAL)
      : (!isNaN(smpL) && !isNaN(stdL) ? smpL - stdL : 0);
    const dA = hasDeltaA
      ? parseFloat(formula.DELTAA)
      : (!isNaN(smpA) && !isNaN(stdA) ? smpA - stdA : 0);
    const dB = hasDeltaB
      ? parseFloat(formula.DELTAB)
      : (!isNaN(smpB) && !isNaN(stdB) ? smpB - stdB : 0);

    // Si falta el patrón pero tenemos la muestra y los deltas: Patrón = Muestra - Delta
    if (isNaN(stdL)) {
      if (!isNaN(smpL) && hasDeltaL) stdL = smpL - dL;
      else if (!isNaN(smpL)) stdL = smpL;
      else stdL = 0;
    }
    if (isNaN(stdA)) {
      if (!isNaN(smpA) && hasDeltaA) stdA = smpA - dA;
      else if (!isNaN(smpA)) stdA = smpA;
      else stdA = 0;
    }
    if (isNaN(stdB)) {
      if (!isNaN(smpB) && hasDeltaB) stdB = smpB - dB;
      else if (!isNaN(smpB)) stdB = smpB;
      else stdB = 0;
    }

    // Si falta la muestra pero tenemos el patrón y los deltas: Muestra = Patrón + Delta
    if (isNaN(smpL)) smpL = stdL + dL;
    if (isNaN(smpA)) smpA = stdA + dA;
    if (isNaN(smpB)) smpB = stdB + dB;

    const payloadNav = {
      standardFromFormula: {
        l: stdL,
        a: stdA,
        b: stdB,
        name: formula.NOMBREFORMULA || 'Patrón de Fórmula'
      },
      sampleFromQC: {
        l: smpL,
        a: smpA,
        b: smpB,
        hex: labToHex(smpL, smpA, smpB),
        name: formula.LOTE
          ? `${formula.NOMBREFORMULA} - Lote ${formula.LOTE}`
          : (formula.NOMBREFORMULA ? `${formula.NOMBREFORMULA} (Muestra)` : 'Muestra')
      },
      idFormula: formula.IDFORMULA || formula.ID ? String(formula.IDFORMULA || formula.ID) : undefined,
      lote: formula.LOTE ? String(formula.LOTE) : undefined,
      formulaName: formula.NOMBREFORMULA || undefined,
      returnTo: '/formulas',
      sourceFrom: 'formulas'
    };

    console.log('[FORMULAS -> QC] Enviando datos a Control de Calidad:', {
      formulaOriginal: {
        id: formula.ID,
        nombre: formula.NOMBREFORMULA,
        lote: formula.LOTE,
        LO: formula.LO,
        AO: formula.AO,
        BO: formula.BO,
        L: formula.L,
        A: formula.A,
        B: formula.B,
        DELTAL: formula.DELTAL,
        DELTAA: formula.DELTAA,
        DELTAB: formula.DELTAB,
        DELTA: formula.DELTA
      },
      deltasCalculados: { dL, dA, dB },
      payloadEnviado: payloadNav
    });

    navigate('/quality-control', {
      state: payloadNav
    });
  };

  // Helper to format date string
  const formatDate = (dateStr: string) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0F14] text-slate-200 font-sans flex flex-col overflow-x-hidden">
      {/* ── Header ── */}
      <header className="fixed top-0 z-10 flex w-full items-center justify-between border-b border-black/10 bg-[#CC5200] shadow-lg px-4 py-4">
        <button onClick={() => navigate('/', { state: { activeView: 'colorimetria' } })} className="p-2 text-black hover:text-white transition-colors" title="Volver al Dashboard">
          <ArrowLeft className="h-6 w-6 text-white" />
        </button>
        <h1 className="text-lg font-semibold uppercase tracking-tight text-white">Fórmulas Personales</h1>
        <div className="w-10"></div>
      </header>

      <main className="pt-24 px-4 max-w-2xl mx-auto w-full flex-grow">
        {/* ── Search Mode Tabs ── */}
        <div className="flex gap-2 mb-3">
          <button
            type="button"
            onClick={() => {
              if (inputMode === 'manual') {
                setShowManualSearch((prev) => !prev);
              } else {
                setInputMode('manual');
                setShowManualSearch(true);
                handleManualSearch();
              }
            }}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all border ${inputMode === 'manual' && showManualSearch
              ? 'bg-[#CC5200]/20 border-[#CC5200]/50 text-[#CC5200]'
              : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-600'
              }`}
          >
            <Keyboard className="h-3.5 w-3.5" />
            Manual
          </button>
          <button
            type="button"
            onClick={() => {
              setInputMode('device');
              setShowManualSearch(false);
              if (!deviceLab) {
                handleDeviceCapture();
              }
            }}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all border ${inputMode === 'device'
              ? 'bg-[#CC5200]/20 border-[#CC5200]/50 text-[#CC5200]'
              : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-600'
              }`}
          >
            <Scan className="h-3.5 w-3.5" />
            Dispositivo
          </button>
        </div>

        {/* ── Manual Search Form (toggleable) ── */}
        <AnimatePresence>
          {inputMode === 'manual' && showManualSearch && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden mb-4"
            >
              <div className="space-y-3 bg-slate-900/50 border border-slate-800 rounded-2xl p-4">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest ml-1 text-slate-400">
                    Código
                  </label>
                  <input
                    type="text"
                    enterKeyHint="next"
                    value={codeSearch}
                    onChange={(e) => setCodeSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.keyCode === 13) {
                        e.preventDefault();
                        nameInputRef.current?.focus();
                      }
                    }}
                    onFocus={(e) => e.target.select()}
                    placeholder="Ej: 1024..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3 text-sm text-slate-900 outline-none transition-all focus:border-[#CC5200]/50"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest ml-1 text-slate-400">
                    Nombre de Fórmula
                  </label>
                  <input
                    ref={nameInputRef}
                    type="text"
                    enterKeyHint="next"
                    value={formulaNameSearch}
                    onChange={(e) => setFormulaNameSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.keyCode === 13) {
                        e.preventDefault();
                        loteInputRef.current?.focus();
                      }
                    }}
                    onFocus={(e) => e.target.select()}
                    placeholder="Ej: Rojo Carmín..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3 text-sm text-slate-900 outline-none transition-all focus:border-[#CC5200]/50"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold uppercase tracking-widest ml-1 text-slate-400">
                    Lote
                  </label>
                  <input
                    ref={loteInputRef}
                    type="text"
                    enterKeyHint="next"
                    value={loteSearch}
                    onChange={(e) => setLoteSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.keyCode === 13) {
                        e.preventDefault();
                        clientInputRef.current?.focus();
                      }
                    }}
                    onFocus={(e) => e.target.select()}
                    placeholder="Ej: L-2025..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3 text-sm text-slate-900 outline-none transition-all focus:border-[#CC5200]/50"
                  />
                </div>

                <div className="flex flex-col gap-1 relative">
                  <label className="text-[10px] font-bold uppercase tracking-widest ml-1 text-slate-400">
                    Cliente
                  </label>
                  <div className="relative">
                    <input
                      ref={clientInputRef}
                      type="text"
                      enterKeyHint="done"
                      value={clientSearchText}
                      onChange={(e) => {
                        setClientSearchText(e.target.value);
                        if (selectedClient && e.target.value !== selectedClient.NOMBRE) {
                          setSelectedClient(null);
                        }
                      }}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.keyCode === 13) && clientSuggestions.length > 0) {
                          e.preventDefault();
                          e.stopPropagation();
                          const first = clientSuggestions[0];
                          setSelectedClient(first);
                          setClientSearchText(first.NOMBRE || '');
                          setShowClientDropdown(false);
                          lInputRef.current?.focus();
                        }
                      }}
                      onFocus={(e) => {
                        e.target.select();
                        if (clientSuggestions.length > 0 && !selectedClient) {
                          setShowClientDropdown(true);
                        }
                      }}
                      onBlur={() => {
                        setTimeout(() => setShowClientDropdown(false), 150);
                      }}
                      placeholder="Escriba 3+ caracteres para buscar cliente..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3 pr-8 text-sm text-slate-900 outline-none transition-all focus:border-[#CC5200]/50"
                    />
                    {(clientSearchText || selectedClient) && (
                      <button
                        type="button"
                        onClick={() => {
                          setClientSearchText('');
                          setSelectedClient(null);
                          setClientSuggestions([]);
                          setShowClientDropdown(false);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 text-xs font-bold"
                        title="Limpiar cliente"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {showClientDropdown && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 max-h-48 overflow-y-auto bg-slate-900 border border-slate-700 rounded-xl shadow-lg">
                      {isSearchingClients ? (
                        <div className="px-3 py-2 text-xs text-slate-500">Buscando clientes...</div>
                      ) : clientSuggestions.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-slate-500">No se encontraron clientes</div>
                      ) : (
                        clientSuggestions.map((c, idx) => (
                          <button
                            key={c.CODIGO}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSelectedClient(c);
                              setClientSearchText(c.NOMBRE);
                              setShowClientDropdown(false);
                              lInputRef.current?.focus();
                            }}
                            className={`w-full text-left px-3 py-2 text-xs transition-colors border-b last:border-b-0 border-slate-800 ${idx === 0
                              ? 'bg-[#CC5200]/20 text-[#CC5200] font-semibold'
                              : 'text-slate-200 hover:bg-slate-800'
                              }`}
                          >
                            {c.NOMBRE}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-1">
                  {[
                    { label: 'L*', value: patronL },
                    { label: 'a*', value: patronA },
                    { label: 'b*', value: patronB },
                  ].map((field) => (
                    <div key={field.label} className="flex flex-col gap-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest ml-1 text-slate-400">
                        {field.label}
                      </label>
                      <input
                        ref={field.label === 'L*' ? lInputRef : undefined}
                        type="number"
                        step="0.01"
                        value={field.value}
                        onChange={(e) => handleLabChange(field.label, e.target.value)}
                        onFocus={(e) => e.target.select()}
                        placeholder="0.00"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3 text-center text-sm font-mono text-slate-900 outline-none transition-all focus:border-[#CC5200]/50"
                      />
                    </div>
                  ))}
                </div>

                <div className="relative my-2">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-800" />
                  </div>
                  <div className="relative flex justify-center">
                    <span className="bg-[#0A0F14] px-3 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                      O RGB
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                  {[
                    { label: 'R', value: patronRed, max: 255, step: '1' },
                    { label: 'G', value: patronGreen, max: 255, step: '1' },
                    { label: 'B', value: patronBlue, max: 255, step: '1' },
                  ].map((field) => (
                    <div key={field.label} className="flex flex-col gap-1">
                      <label className="text-[10px] font-bold uppercase tracking-widest ml-1 text-slate-400">
                        {field.label}
                      </label>
                      <input
                        type="number"
                        min="0"
                        max={field.max}
                        step={field.step}
                        value={field.value}
                        onChange={(e) => handleRgbChange(field.label, e.target.value)}
                        onFocus={(e) => e.target.select()}
                        placeholder="0"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3 text-center text-sm font-mono text-slate-900 outline-none transition-all focus:border-[#CC5200]/50"
                      />
                    </div>
                  ))}
                </div>

                {/* Results count selector */}
                <div className="flex items-center gap-3 pt-1">
                  <div className="flex items-center gap-2 flex-1">
                    <Sliders className="h-3.5 w-3.5 text-[#a38105]" />
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Resultados:</span>
                  </div>
                  <div className="flex gap-1.5">
                    {[5, 10, 20, 50].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setMaxResults(n)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${maxResults === n
                          ? 'bg-[#CC5200]/20 border-[#CC5200]/50 text-[#CC5200]'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-800 text-slate-500 hover:border-slate-400 dark:hover:border-slate-600'
                          }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={handleManualSearch}
                  disabled={loading}
                  className={`w-full flex items-center justify-center gap-3 py-3.5 rounded-2xl font-bold text-xs uppercase tracking-widest transition-all shadow-xl mt-2 ${!loading
                    ? 'bg-[#CC5200] text-white shadow-[#CC5200]/30 hover:bg-[#CC5200]/80 active:shadow-none'
                    : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                    }`}
                >
                  {loading && manualSearchParams ? (
                    <>
                      <div className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                      Buscando coincidencias...
                    </>
                  ) : (
                    <>
                      <Search className="h-4 w-4" />
                      Buscar Fórmulas Cercanas
                    </>
                  )}
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {inputMode === 'device' && (
          <div className="mb-4 rounded-xl bg-slate-900 border border-slate-800 p-3 flex items-center justify-between gap-3">
            {deviceLab ? (
              <>
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-lg border border-slate-700 shrink-0"
                    style={{ backgroundColor: labToHex(deviceLab.l, deviceLab.a, deviceLab.b) }}
                  />
                  <div className="flex flex-col justify-center text-xs text-slate-300 truncate">
                    <span className="font-bold text-black block">Lectura del dispositivo</span>
                    <span className="text-[14px] font-bold leading-tight text-black">
                      L: {deviceLab.l.toFixed(2)} · a: {deviceLab.a.toFixed(2)} · b: {deviceLab.b.toFixed(2)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleDeviceCapture}
                    disabled={isMeasuring}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#CC5200] text-white text-[10px] font-bold uppercase tracking-wider hover:bg-[#b54900] transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${isMeasuring ? 'animate-spin' : ''}`} />
                    {isMeasuring ? 'Midiendo...' : 'Medir'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeviceLab(null)}
                    className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white transition-colors"
                    aria-label="Limpiar lectura"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </>
            ) : (
              <div className="w-full flex items-center justify-between gap-3">
                <span className="text-xs text-slate-400">
                  {isMeasuring ? 'Midiendo color con el dispositivo...' : 'Realiza una lectura con el colorímetro para buscar por ΔE.'}
                </span>
                <button
                  type="button"
                  onClick={handleDeviceCapture}
                  disabled={isMeasuring}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#CC5200] text-white text-[10px] font-bold uppercase tracking-wider hover:bg-[#b54900] transition-colors shrink-0 disabled:opacity-50"
                >
                  <Scan className="h-3.5 w-3.5" />
                  {isMeasuring ? 'Midiendo...' : 'Capturar'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── Sort Toggle ── */}
        {inputMode !== 'device' && (
          <div className="flex gap-2 mb-6 items-center">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mr-2">Ordenar:</span>
            <button
              onClick={() => setSortBy('FECHA')}
              className={`formula-sort-btn ${sortBy === 'FECHA' ? 'formula-sort-btn--active' : ''}`}
            >
              Más Reciente
            </button>
            <button
              onClick={() => setSortBy('NOMBREFORMULA')}
              className={`formula-sort-btn ${sortBy === 'NOMBREFORMULA' ? 'formula-sort-btn--active' : ''}`}
            >
              Nombre
            </button>
          </div>
        )}

        {/* ── Content ── */}
        {loading ? (
          <div className="flex justify-center py-20">
            <div className="formula-spinner"></div>
          </div>
        ) : formulas.length > 0 ? (
          <>
            <div className="grid gap-4">
              {formulas.map((formula, index) => {
                const formulaColor = getFormulaColor(formula);
                return (
                  <motion.div
                    key={`${formula.ID}-${index}`}
                    ref={formulas.length === index + 1 ? lastFormulaElementRef : null}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: Math.min(index * 0.04, 0.3) }}
                    onClick={() => handleFormulaClick(formula)}
                    className="formula-card"
                  >
                    {/* Top accent bar using formula color */}
                    <div
                      className="formula-card__accent"
                      style={{ background: `linear-gradient(90deg, ${formulaColor}, ${formulaColor}88)` }}
                    />

                    {/* Card body */}
                    <div className="formula-card__body">
                      {/* Row 1: Color circle + Name + Date */}
                      <div className="flex items-start gap-3">
                        {/* Color circle */}
                        <div
                          className="formula-card__color-circle"
                          style={{ backgroundColor: formulaColor, boxShadow: 'none', border: 'none' }}
                          title="Vista de color"
                        />

                        {/* Name + Code */}
                        <div className="flex-1 min-w-0">
                          <h3 className="formula-card__name">{formula.NOMBREFORMULA}</h3>
                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            <span className="formula-card__code">
                              <Tag className="h-3 w-3 shrink-0" />
                              {formula.CODIGO || 'SIN CÓDIGO'}
                            </span>
                            {formula.LOTE && (
                              <span className="formula-card__lote">
                                Lote: {formula.LOTE}
                              </span>
                            )}
                          </div>
                          {(formula.NOMBRECLI || formula.CLIENTE) && (
                            <div className="formula-card__client mt-1">
                              <User className="h-3 w-3 shrink-0" />
                              <span>{formula.NOMBRECLI || formula.CLIENTE}</span>
                            </div>
                          )}
                        </div>

                        {/* Date + Base badge (right) */}
                        <div className="shrink-0 text-right flex flex-col items-end gap-1.5">
                          {formula.FECHA && (
                            <div className="formula-card__date">
                              <Calendar className="h-3 w-3 shrink-0" />
                              <span>{formatDate(formula.FECHA)}</span>
                            </div>
                          )}
                          {formula.CBASE && (
                            <div className="formula-card__base-badge">
                              {formula.CBASE}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Row 3: Delta Values + Quality Control */}
                      <div className="flex items-center gap-3 mt-3">
                        {/* Delta LAB values + Delta E - compact inline */}
                        <div className="formula-card__lab-row">
                          {(() => {
                            const hasLabSearchValues = Boolean(formula._usedLab && typeof formula._deltaE === 'number');
                            const dL = hasLabSearchValues
                              ? formula._usedLab.l
                              : (formula.DELTAL != null && formula.DELTAL !== ''
                                ? parseFloat(formula.DELTAL)
                                : (parseFloat(formula.L || '0') - parseFloat(formula.LO || '0')));
                            const dA = hasLabSearchValues
                              ? formula._usedLab.a
                              : (formula.DELTAA != null && formula.DELTAA !== ''
                                ? parseFloat(formula.DELTAA)
                                : (parseFloat(formula.A || '0') - parseFloat(formula.AO || '0')));
                            const dB = hasLabSearchValues
                              ? formula._usedLab.b
                              : (formula.DELTAB != null && formula.DELTAB !== ''
                                ? parseFloat(formula.DELTAB)
                                : (parseFloat(formula.B || '0') - parseFloat(formula.BO || '0')));
                            const dE = hasLabSearchValues
                              ? formula._deltaE
                              : (formula.DELTA != null && formula.DELTA !== ''
                                ? parseFloat(formula.DELTA)
                                : null);
                            const fmtDelta = (v: number) =>
                              hasLabSearchValues ? v.toFixed(2) : ((v >= 0 ? '+' : '') + v.toFixed(2));
                            const deltaColor = (v: number) =>
                              Math.abs(v) < 0.5 ? 'text-emerald-400' : Math.abs(v) < 1.5 ? 'text-yellow-400' : 'text-red-400';
                            return (
                              <>
                                <div className="formula-card__lab-item">
                                  <span className="formula-card__lab-label">{hasLabSearchValues ? 'L' : 'ΔL'}</span>
                                  <span className={`formula-card__lab-value font-mono ${deltaColor(dL)}`}>{fmtDelta(dL)}</span>
                                </div>
                                <div className="formula-card__lab-divider" />
                                <div className="formula-card__lab-item">
                                  <span className="formula-card__lab-label">{hasLabSearchValues ? 'a' : 'Δa'}</span>
                                  <span className={`formula-card__lab-value font-mono ${deltaColor(dA)}`}>{fmtDelta(dA)}</span>
                                </div>
                                <div className="formula-card__lab-divider" />
                                <div className="formula-card__lab-item">
                                  <span className="formula-card__lab-label">{hasLabSearchValues ? 'b' : 'Δb'}</span>
                                  <span className={`formula-card__lab-value font-mono ${deltaColor(dB)}`}>{fmtDelta(dB)}</span>
                                </div>
                                {dE !== null && (
                                  <>
                                    <div className="formula-card__lab-divider" />
                                    <div className="formula-card__lab-item">
                                      <span className="formula-card__lab-label">ΔE</span>
                                      <span className={`formula-card__lab-value font-mono ${deltaColor(dE)}`}>{dE.toFixed(2)}</span>
                                    </div>
                                  </>
                                )}
                              </>
                            );
                          })()}
                        </div>

                        {/* Quality control button */}
                        <button
                          onClick={(e) => handleQualityControl(e, formula)}
                          className="formula-card__qc-btn"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Control de Calidad</span>
                          <span className="sm:hidden">QC</span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
            {loadingMore && (
              <div className="flex justify-center py-8">
                <div className="formula-spinner formula-spinner--sm"></div>
              </div>
            )}
            {!hasMore && formulas.length > 0 && (
              <p className="text-center py-8 text-[10px] text-slate-600 uppercase tracking-widest">Fin de los resultados</p>
            )}
          </>
        ) : (
          <div className="text-center py-20 text-slate-600 bg-slate-900/20 rounded-2xl border border-dashed border-slate-800">
            <Beaker className="h-10 w-10 mx-auto mb-4 text-slate-800" />
            <p className="text-sm italic">No se encontraron fórmulas personales.</p>
          </div>
        )}
      </main>

      <footer className="p-6 text-center mt-auto">
        <p className="text-[10px] text-slate-700 uppercase tracking-widest">Base de Datos de Colorimetría Personalizada • Quimresa S.A.</p>
      </footer>

      {/* Draggable FAB Scroll to Top */}
      {showScrollTop && (
        <motion.div
          drag
          dragMomentum={false}
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{ opacity: 1, scale: 1 }}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.9, cursor: 'grabbing' }}
          className="fixed bottom-8 right-8 z-50 cursor-grab active:cursor-grabbing"
          style={{ touchAction: 'none' }}
        >
          <button
            onClick={scrollToTop}
            className="formula-fab"
          >
            <ChevronUp className="h-7 w-7" />
          </button>
        </motion.div>
      )}

      <DetalleFormula
        formula={selectedFormula}
        isOpen={showDetail}
        onClose={() => setShowDetail(false)}
        initialTab={detailInitialTab}
        deviceLab={inputMode === 'device' ? deviceLab : null}
      />

      {/* EscaneoQC Modal */}
      <AnimatePresence>
        {showEscaneoModal && (
          <EscaneoQC
            mode="standard"
            returnTo="/formulas"
            onClose={() => setShowEscaneoModal(false)}
            onConfirm={handleEscaneoConfirm}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
