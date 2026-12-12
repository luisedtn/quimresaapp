import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, Search, Beaker, Filter, ChevronUp, ClipboardCheck, Tag, Box, Scroll, Keyboard, Scan, RefreshCw, X, Sliders } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { API_BASE_URL } from '../config';
import DetalleFormula from '../components/DetalleFormula';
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
    const l = f.L !== undefined && f.L !== null ? f.L : f.l;
    const a = f.A !== undefined && f.A !== null ? f.A : f.a;
    const b = f.B !== undefined && f.B !== null ? f.B : f.b;
    if (l === undefined || l === null || l === '') return '#1e293b';
    return labToHex(parseFloat(String(l)), parseFloat(String(a || '0')), parseFloat(String(b || '0')));
};

const STANDARD_FORMULAS_STATE_KEY = 'standard_formulas_view_state';

function loadSavedStandardFormulasState() {
    try {
        const raw = sessionStorage.getItem(STANDARD_FORMULAS_STATE_KEY);
        if (!raw) return null;
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

export default function StandardFormulas({ onLogout }: { onLogout: () => void }) {
    const navigate = useNavigate();
    const location = useLocation();
    const { isConnected, measure, isMeasuring } = useNixDevice();
    const [showEscaneoModal, setShowEscaneoModal] = useState(false);

    const savedState = useRef(loadSavedStandardFormulasState()).current;

    const [inputMode, setInputMode] = useState<'manual' | 'device'>(savedState?.inputMode ?? 'manual');
    const [showManualSearch, setShowManualSearch] = useState<boolean>(savedState?.showManualSearch ?? false);
    const [deviceLab, setDeviceLab] = useState<{ l: number; a: number; b: number } | null>(savedState?.deviceLab ?? null);
    const [maxResults, setMaxResults] = useState<number>(savedState?.maxResults ?? 10);

    // Manual search state (matching ColorMatch)
    const [formulaNameSearch, setFormulaNameSearch] = useState<string>(savedState?.formulaNameSearch ?? '');
    const [clientSearchText, setClientSearchText] = useState('');
    const [selectedClient, setSelectedClient] = useState<{ CODIGO: number; NOMBRE: string } | null>(null);
    const [clientSuggestions, setClientSuggestions] = useState<{ CODIGO: number; NOMBRE: string }[]>([]);
    const [showClientDropdown, setShowClientDropdown] = useState(false);
    const [isSearchingClients, setIsSearchingClients] = useState(false);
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
        name: string;
        lab: { l: number; a: number; b: number } | null;
    } | null>(savedState?.manualSearchParams ?? null);

    const [formulas, setFormulas] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    const [marcas, setMarcas] = useState<any[]>([]);
    const [cartas, setCartas] = useState<any[]>([]);
    const [productos, setProductos] = useState<any[]>([]);

    const [selectedIDMarca, setSelectedIDMarca] = useState<string>(savedState?.selectedIDMarca ?? '');
    const [selectedIDProducto, setSelectedIDProducto] = useState<string>(savedState?.selectedIDProducto ?? '');
    const [selectedIDCarta, setSelectedIDCarta] = useState<string>(savedState?.selectedIDCarta ?? '');

    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [showFilters, setShowFilters] = useState(false);

    const [selectedFormula, setSelectedFormula] = useState<any>(null);
    const [showDetail, setShowDetail] = useState(false);
    const [detailInitialTab, setDetailInitialTab] = useState<'mezcla' | 'lab' | 'procesos' | 'obs' | 'fichatecnica' | 'fichaseguridad'>('mezcla');

    // Manejar retorno desde Control de Calidad con detalle de fórmula abierto
    useEffect(() => {
        const state = location.state as { openDetail?: boolean; formula?: any; initialTab?: any } | null;
        if (state?.openDetail && state?.formula) {
            setSelectedFormula(state.formula);
            if (state.initialTab) {
                setDetailInitialTab(state.initialTab);
            }
            setShowDetail(true);
            window.history.replaceState({}, document.title);
        }
    }, [location.state]);
    const [showScrollTop, setShowScrollTop] = useState(false);

    useEffect(() => {
        const handleScroll = () => {
            setShowScrollTop(window.scrollY > 280);
        };
        window.addEventListener('scroll', handleScroll, { passive: true });
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    const scrollToTop = () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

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
            name: formulaNameSearch.trim(),
            lab: hasLab ? { l, a, b } : null,
        });
    };

    // Fetch initial data (Filters)
    useEffect(() => {
        const fetchData = async () => {
            const token = localStorage.getItem('token');
            try {
                const [resM, resC, resP] = await Promise.all([
                    fetch(`${API_BASE_URL}/api/marcas`, { headers: { Authorization: `Bearer ${token}` } }),
                    fetch(`${API_BASE_URL}/api/cartas`, { headers: { Authorization: `Bearer ${token}` } }),
                    fetch(`${API_BASE_URL}/api/productos-standard`, { headers: { Authorization: `Bearer ${token}` } }),
                ]);

                if (resM.ok) setMarcas(await resM.json());
                if (resC.ok) setCartas(await resC.json());
                if (resP.ok) setProductos(await resP.json());
            } catch (err) {
                console.error("Error fetching filters:", err);
            }
        };
        fetchData();
    }, []);

    const observer = useRef<IntersectionObserver | null>(null);
    const lastElementRef = useCallback((node: any) => {
        if (loading || loadingMore) return;
        if (observer.current) observer.current.disconnect();
        observer.current = new IntersectionObserver(entries => {
            if (entries[0].isIntersecting && hasMore) {
                setPage(prev => prev + 1);
            }
        });
        if (node) observer.current.observe(node);
    }, [loading, loadingMore, hasMore]);

    const handleDeviceCapture = () => {
        setShowEscaneoModal(true);
    };

    const handleEscaneoConfirm = (result: { l: number; a: number; b: number; hex: string; name: string }) => {
        console.log('[StandardFormulas] Valores devueltos por EscaneoQC:', result);
        setShowEscaneoModal(false);
        const nextLab = {
            l: parseFloat(result.l.toFixed(2)),
            a: parseFloat(result.a.toFixed(2)),
            b: parseFloat(result.b.toFixed(2)),
        };
        console.log('[StandardFormulas] Asignando deviceLab:', nextLab);
        setDeviceLab(nextLab);
    };

    useEffect(() => {
        if (isConnected && (location.state?.autoRead || location.state?.escaneoMode)) {
            navigate('.', { replace: true, state: { ...location.state, autoRead: undefined, escaneoMode: undefined } });
            setInputMode('device');
            setTimeout(() => setShowEscaneoModal(true), 200);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isConnected, location.state, navigate]);

    useEffect(() => {
        setFormulas([]);
        setPage(1);
        setHasMore(true);
    }, [manualSearchParams, selectedIDMarca, selectedIDProducto, selectedIDCarta, inputMode, deviceLab, maxResults]);

    useEffect(() => {
        const fetchFormulas = async () => {
            const token = localStorage.getItem('token');
            if (page === 1) setLoading(true);
            else setLoadingMore(true);

            try {
                const activeLab = inputMode === 'device' ? deviceLab : manualSearchParams?.lab ?? null;
                const activeName = inputMode === 'manual' ? (manualSearchParams?.name ?? '') : formulaNameSearch.trim();
                const isLabSearch = activeLab !== null;

                if (isLabSearch && activeLab) {
                    const hasFilters = Boolean(selectedIDMarca || selectedIDProducto || selectedIDCarta || activeName);
                    const res = await fetch(`${API_BASE_URL}/api/color-match`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${token}`,
                        },
                        body: JSON.stringify({
                            l: activeLab.l,
                            a: activeLab.a,
                            b: activeLab.b,
                            ...(activeName ? { formulaName: activeName } : {}),
                            limit: hasFilters ? 200 : maxResults * 2,
                        }),
                    });

                    if (res.status === 401 || res.status === 403) {
                        onLogout();
                        return;
                    }

                    const data = await res.json();
                    const scored = (Array.isArray(data) ? data : [])
                        .filter((d: any) => d.source !== 'personal' && d.formula)
                        .map((d: any) => ({ ...d.formula, _deltaE: d.deltaE }))
                        .filter((f: any) => {
                            if (selectedIDMarca && String(f.IDMARCA) !== String(selectedIDMarca)) return false;
                            if (selectedIDProducto && String(f.IDPRODUCTO) !== String(selectedIDProducto)) return false;
                            if (selectedIDCarta && String(f.IDCARTA) !== String(selectedIDCarta)) return false;
                            return true;
                        })
                        .sort((a: any, b: any) => a._deltaE - b._deltaE)
                        .slice(0, maxResults);

                    setFormulas(scored);
                    setHasMore(false);
                } else {
                    let url = `${API_BASE_URL}/api/formulas-standard?page=${page}&limit=${maxResults}&q=${encodeURIComponent(activeName)}`;
                    if (selectedIDMarca) url += `&idmarca=${selectedIDMarca}`;
                    if (selectedIDProducto) url += `&idproducto=${selectedIDProducto}`;
                    if (selectedIDCarta) url += `&idcarta=${selectedIDCarta}`;

                    const response = await fetch(url, {
                        headers: { Authorization: `Bearer ${token}` }
                    });

                    if (response.status === 401 || response.status === 403) {
                        onLogout();
                        return;
                    }

                    const data = await response.json();
                    if (page === 1) setFormulas(data);
                    else setFormulas(prev => [...prev, ...data]);
                    setHasMore(data.length === maxResults);
                }
            } catch (err) {
                console.error("Error fetching standard formulas:", err);
            } finally {
                setLoading(false);
                setLoadingMore(false);
            }
        };

        fetchFormulas();
    }, [page, manualSearchParams, selectedIDMarca, selectedIDProducto, selectedIDCarta, inputMode, deviceLab, maxResults]);

    const handleFormulaClick = (f: any) => {
        // Standard formulas usually use different field names in DB than Personal ones
        // We map them to match DetalleFormula expectations
        const mapped = {
            ...f,
            NOMBREFORMULA: f.NOMBRE,
            L: f.L, A: f.A, B: f.B,
            LO: f.LO, AO: f.AO, BO: f.BO,
            DELTA: f.DELTA,
            PRODUCTO: f.producto?.PRODUCTO || f.PRODUCTO,
            CBASE: f.BASE,
            CARTA: f.carta?.CARTA || f.CARTA,
            // Map other fields as needed
        };
        setSelectedFormula(mapped);
        setShowDetail(true);
    };

    // Persistir estado de búsqueda y tabs para restaurar al volver de QC u otras vistas
    useEffect(() => {
        try {
            sessionStorage.setItem(STANDARD_FORMULAS_STATE_KEY, JSON.stringify({
                inputMode,
                showManualSearch,
                deviceLab,
                maxResults,
                formulaNameSearch,
                patronL,
                patronA,
                patronB,
                patronRed,
                patronGreen,
                patronBlue,
                manualSearchParams,
                selectedIDMarca,
                selectedIDProducto,
                selectedIDCarta,
            }));
        } catch {
            // Ignorar errores de almacenamiento
        }
    }, [
        inputMode,
        showManualSearch,
        deviceLab,
        maxResults,
        formulaNameSearch,
        patronL,
        patronA,
        patronB,
        patronRed,
        patronGreen,
        patronBlue,
        manualSearchParams,
        selectedIDMarca,
        selectedIDProducto,
        selectedIDCarta,
    ]);

    const handleQualityControl = (e: React.MouseEvent, formula: any) => {
        e.stopPropagation();

        if (inputMode === 'device' && deviceLab) {
            const smpL = parseFloat(String(formula.L ?? formula.l ?? 0)) || 0;
            const smpA = parseFloat(String(formula.A ?? formula.a ?? 0)) || 0;
            const smpB = parseFloat(String(formula.B ?? formula.b ?? 0)) || 0;

            navigate('/quality-control', {
                state: {
                    standardFromFormula: {
                        l: deviceLab.l,
                        a: deviceLab.a,
                        b: deviceLab.b,
                        name: 'Lectura del dispositivo'
                    },
                    sampleFromQC: {
                        l: smpL,
                        a: smpA,
                        b: smpB,
                        hex: labToHex(smpL, smpA, smpB),
                        name: formula.NOMBRE || 'Estándar'
                    },
                    idFormula: formula.id ? String(formula.id) : undefined,
                    lote: formula.LOTE ? String(formula.LOTE) : undefined,
                    formulaName: formula.NOMBRE || undefined,
                    returnTo: '/libraries',
                    sourceFrom: 'standard-formulas'
                }
            });
            return;
        }

        navigate('/quality-control', {
            state: {
                standardFromFormula: {
                    l: parseFloat(String(formula.L ?? formula.l ?? '0')),
                    a: parseFloat(String(formula.A ?? formula.a ?? '0')),
                    b: parseFloat(String(formula.B ?? formula.b ?? '0')),
                    name: formula.NOMBRE || 'Estándar'
                },
                sampleFromQC: {
                    l: 0,
                    a: 0,
                    b: 0,
                    hex: labToHex(0, 0, 0),
                    name: 'Muestra'
                },
                idFormula: formula.id ? String(formula.id) : undefined,
                lote: formula.LOTE ? String(formula.LOTE) : undefined,
                formulaName: formula.NOMBRE || undefined,
                returnTo: '/libraries',
                sourceFrom: 'standard-formulas'
            }
        });
    };

    return (
        <div className="min-h-screen bg-[#0A0F14] text-slate-200 font-sans flex flex-col overflow-x-hidden">
            <header className="fixed top-0 z-10 flex w-full items-center justify-between border-b border-black/10 bg-[#CC5200] shadow-lg px-4 py-4">
                <button onClick={() => navigate('/', { state: { activeView: 'colorimetria' } })} className="p-2 text-white hover:text-white/80 transition-colors">
                    <ArrowLeft className="h-6 w-6 text-white" />
                </button>
                <h1 className="text-lg font-semibold uppercase tracking-tight text-white">Fórmulas Standard</h1>
                <button
                    onClick={() => setShowFilters(!showFilters)}
                    className={`p-2 rounded-lg transition-all ${showFilters ? 'bg-black/20 text-white' : 'text-white hover:bg-white/10'}`}
                >
                    <Filter className="h-5 w-5 text-white" />
                </button>
            </header>

            <main className="pt-24 px-4 max-w-2xl mx-auto w-full flex-grow">
                {/* Search Mode Tabs */}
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

                {/* Manual Search Form (toggleable, matching ColorMatch) */}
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
                                        Nombre de Fórmula
                                    </label>
                                    <input
                                        type="text"
                                        enterKeyHint="next"
                                        value={formulaNameSearch}
                                        onChange={(e) => setFormulaNameSearch(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.keyCode === 13) {
                                                e.preventDefault();
                                                lInputRef.current?.focus();
                                            }
                                        }}
                                        onFocus={(e) => e.target.select()}
                                        placeholder="Ej: Rojo Carmín..."
                                        className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3 text-sm text-slate-900 outline-none transition-all focus:border-[#CC5200]/50"
                                    />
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

                {/* Filters Panel */}
                <AnimatePresence>
                    {showFilters && (
                        <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="overflow-hidden mb-6 space-y-3"
                        >
                            <div className="grid grid-cols-1 gap-3 p-4 bg-slate-900/50 rounded-2xl border border-slate-800">
                                <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                        <Tag className="h-3 w-3" /> Marca
                                    </label>
                                    <select
                                        value={selectedIDMarca}
                                        onChange={e => setSelectedIDMarca(e.target.value)}
                                        className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-white outline-none focus:border-[#B85D00]"
                                    >
                                        <option value="">Todas las marcas</option>
                                        {marcas.map(m => <option key={m.ID} value={m.ID}>{m.NOMBRE}</option>)}
                                    </select>
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                        <Box className="h-3 w-3" /> Producto
                                    </label>
                                    <select
                                        value={selectedIDProducto}
                                        onChange={e => setSelectedIDProducto(e.target.value)}
                                        className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-white outline-none focus:border-[#B85D00]"
                                    >
                                        <option value="">Todos los productos</option>
                                        {productos.map(p => <option key={p.ID} value={p.ID}>{p.PRODUCTO}</option>)}
                                    </select>
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                        <Scroll className="h-3 w-3" /> Carta
                                    </label>
                                    <select
                                        value={selectedIDCarta}
                                        onChange={e => setSelectedIDCarta(e.target.value)}
                                        className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-white outline-none focus:border-[#B85D00]"
                                    >
                                        <option value="">Todas las cartas</option>
                                        {cartas.map(c => <option key={c.ID} value={c.ID}>{c.CARTA}</option>)}
                                    </select>
                                </div>

                                <button
                                    onClick={() => {
                                        setSelectedIDMarca('');
                                        setSelectedIDProducto('');
                                        setSelectedIDCarta('');
                                        setFormulaNameSearch('');
                                        setClientSearchText('');
                                        setSelectedClient(null);
                                        setPatronL('');
                                        setPatronA('');
                                        setPatronB('');
                                        setPatronRed('');
                                        setPatronGreen('');
                                        setPatronBlue('');
                                        labRef.current = { l: '', a: '', b: '' };
                                        rgbRef.current = { r: '', g: '', b: '' };
                                        setManualSearchParams(null);
                                    }}
                                    className="mt-2 text-[10px] font-bold text-[#B85D00] uppercase tracking-widest hover:text-[#9E4F00] transition-colors"
                                >
                                    Limpiar Filtros
                                </button>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {loading ? (
                    <div className="flex justify-center py-20">
                        <div className="formula-spinner"></div>
                    </div>
                ) : formulas.length > 0 ? (
                    <div className="grid gap-4">
                        {formulas.map((f, index) => (
                            <motion.div
                                key={f.id}
                                ref={formulas.length === index + 1 ? lastElementRef : null}
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                onClick={() => handleFormulaClick(f)}
                                className="elegant-card flex overflow-hidden cursor-pointer active:scale-[0.98] transition-all"
                            >
                                <div
                                    className="w-20 min-w-[5rem] border-r border-slate-800"
                                    style={{
                                        backgroundColor: getFormulaColor(f)
                                    }}
                                />
                                <div className="flex-grow p-4">
                                    <div className="flex items-start justify-between gap-2 mb-1">
                                        <h3 className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{f.NOMBRE}</h3>
                                        <button
                                            onClick={(e) => handleQualityControl(e, f)}
                                            className="formula-card__qc-btn shrink-0"
                                        >
                                            <ClipboardCheck className="h-3.5 w-3.5" />
                                            <span>QC</span>
                                        </button>
                                    </div>
                                    <div className="flex flex-wrap gap-2 mb-3">
                                        {f.marca && <span className="formula-card__base-badge">{f.marca.NOMBRE}</span>}
                                        {f.producto && <span className="formula-card__code text-[8px]">{f.producto.PRODUCTO}</span>}
                                    </div>
                                    <div className="flex items-center gap-2 mt-3">
                                        {(f.L !== undefined && f.L !== null || f.l !== undefined) && (
                                            <div className="formula-card__lab-row flex-1 min-w-0" style={{ flex: 1 }}>
                                                <div className="formula-card__lab-item">
                                                    <span className="formula-card__lab-label">L</span>
                                                    <span className="formula-card__lab-value font-mono">{parseFloat(String(f.L ?? f.l)).toFixed(2)}</span>
                                                </div>
                                                <div className="formula-card__lab-divider" />
                                                <div className="formula-card__lab-item">
                                                    <span className="formula-card__lab-label">a</span>
                                                    <span className="formula-card__lab-value font-mono">{parseFloat(String(f.A ?? f.a ?? 0)).toFixed(2)}</span>
                                                </div>
                                                <div className="formula-card__lab-divider" />
                                                <div className="formula-card__lab-item">
                                                    <span className="formula-card__lab-label">b</span>
                                                    <span className="formula-card__lab-value font-mono">{parseFloat(String(f.B ?? f.b ?? 0)).toFixed(2)}</span>
                                                </div>
                                            </div>
                                        )}
                                        {f._deltaE !== undefined && (
                                            <div className="formula-card__lab-row shrink-0 px-3" style={{ flex: '0 0 auto' }}>
                                                <div className="formula-card__lab-item">
                                                    <span className="formula-card__lab-label">ΔE</span>
                                                    <span className="formula-card__lab-value font-mono text-[#CC5200]">{f._deltaE.toFixed(2)}</span>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </motion.div>
                        ))}
                        {loadingMore && (
                            <div className="flex justify-center py-4">
                                <div className="formula-spinner formula-spinner--sm"></div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="text-center py-20 text-slate-400 bg-slate-900/20 rounded-2xl border border-dashed border-slate-800">
                        <Beaker className="h-10 w-10 mx-auto mb-4 text-slate-500" />
                        <p className="text-sm italic">No se encontraron fórmulas con los filtros seleccionados.</p>
                    </div>
                )}
            </main>

            <AnimatePresence>
                {showScrollTop && (
                    <motion.button
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.8 }}
                        onClick={scrollToTop}
                        className="formula-fab fixed bottom-6 right-6 z-50"
                        aria-label="Volver arriba"
                    >
                        <ChevronUp className="h-6 w-6" />
                    </motion.button>
                )}
            </AnimatePresence>

            <DetalleFormula
                formula={selectedFormula}
                isOpen={showDetail}
                onClose={() => setShowDetail(false)}
                initialTab={detailInitialTab}
                deviceLab={inputMode === 'device' ? deviceLab : null}
                returnTo="/libraries"
                sourceFrom="standard-formulas"
            />

            {/* EscaneoQC Modal */}
            <AnimatePresence>
                {showEscaneoModal && (
                    <EscaneoQC
                        mode="standard"
                        returnTo="/libraries"
                        onClose={() => setShowEscaneoModal(false)}
                        onConfirm={handleEscaneoConfirm}
                    />
                )}
            </AnimatePresence>
        </div>
    );
}
