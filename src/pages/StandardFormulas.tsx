import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, Search, Beaker, Filter, ChevronUp, ClipboardCheck, Tag, Box, Scroll, Keyboard, Scan, RefreshCw, X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { API_BASE_URL } from '../config';
import DetalleFormula from '../components/DetalleFormula';
import { useNixDevice } from '../hooks/useNixDevice';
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

const getFormulaColor = (f: any) => {
    const l = f.L !== undefined && f.L !== null ? f.L : f.l;
    const a = f.A !== undefined && f.A !== null ? f.A : f.a;
    const b = f.B !== undefined && f.B !== null ? f.B : f.b;
    if (l === undefined || l === null || l === '') return '#1e293b';
    return labToHex(parseFloat(String(l)), parseFloat(String(a || '0')), parseFloat(String(b || '0')));
};

export default function StandardFormulas({ onLogout }: { onLogout: () => void }) {
    const navigate = useNavigate();
    const location = useLocation();
    const { isConnected, measure, isMeasuring } = useNixDevice();

    const [inputMode, setInputMode] = useState<'manual' | 'device'>('manual');
    const [deviceLab, setDeviceLab] = useState<{ l: number; a: number; b: number } | null>(null);

    const [formulas, setFormulas] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');

    const [marcas, setMarcas] = useState<any[]>([]);
    const [cartas, setCartas] = useState<any[]>([]);
    const [productos, setProductos] = useState<any[]>([]);

    const [selectedIDMarca, setSelectedIDMarca] = useState('');
    const [selectedIDProducto, setSelectedIDProducto] = useState('');
    const [selectedIDCarta, setSelectedIDCarta] = useState('');

    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [showFilters, setShowFilters] = useState(false);

    const [selectedFormula, setSelectedFormula] = useState<any>(null);
    const [showDetail, setShowDetail] = useState(false);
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

    // Debounce search
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearchTerm(searchTerm);
        }, 400);
        return () => clearTimeout(timer);
    }, [searchTerm]);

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

    const handleDeviceCapture = async () => {
        if (!isConnected) {
            navigate('/colorimetro', { state: { returnTo: '/standard-formulas', autoRead: true } });
            return;
        }
        const result = await measure();
        if (result) {
            setDeviceLab({
                l: parseFloat(result.color.L.toFixed(2)),
                a: parseFloat(result.color.a.toFixed(2)),
                b: parseFloat(result.color.b.toFixed(2)),
            });
        }
    };

    useEffect(() => {
        if (isConnected && location.state?.autoRead) {
            navigate('.', { replace: true, state: { ...location.state, autoRead: undefined } });
            setInputMode('device');
            handleDeviceCapture();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isConnected, location.state, navigate]);

    useEffect(() => {
        setFormulas([]);
        setPage(1);
        setHasMore(true);
    }, [debouncedSearchTerm, selectedIDMarca, selectedIDProducto, selectedIDCarta, inputMode, deviceLab]);

    useEffect(() => {
        const fetchFormulas = async () => {
            const token = localStorage.getItem('token');
            if (page === 1) setLoading(true);
            else setLoadingMore(true);

            try {
                const isDeviceSearch = inputMode === 'device' && deviceLab !== null;
                let url = isDeviceSearch
                    ? `${API_BASE_URL}/api/formulas-standard?page=1&limit=5000`
                    : `${API_BASE_URL}/api/formulas-standard?page=${page}&limit=25&q=${encodeURIComponent(debouncedSearchTerm)}`;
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
                if (isDeviceSearch && deviceLab) {
                    const scored = data
                        .map((f: any) => {
                            const fl = f.L !== undefined && f.L !== null ? f.L : f.l;
                            const fa = f.A !== undefined && f.A !== null ? f.A : f.a;
                            const fb = f.B !== undefined && f.B !== null ? f.B : f.b;
                            if (fl === undefined || fl === null || fl === '') return null;
                            const de = deltaE2000(
                                deviceLab.l,
                                deviceLab.a,
                                deviceLab.b,
                                parseFloat(String(fl)),
                                parseFloat(String(fa ?? 0)),
                                parseFloat(String(fb ?? 0))
                            );
                            return { ...f, _deltaE: de };
                        })
                        .filter(Boolean)
                        .sort((a: any, b: any) => a._deltaE - b._deltaE);
                    setFormulas(scored);
                    setHasMore(false);
                } else {
                    if (page === 1) setFormulas(data);
                    else setFormulas(prev => [...prev, ...data]);
                    setHasMore(data.length === 25);
                }
            } catch (err) {
                console.error("Error fetching standard formulas:", err);
            } finally {
                setLoading(false);
                setLoadingMore(false);
            }
        };

        fetchFormulas();
    }, [page, debouncedSearchTerm, selectedIDMarca, selectedIDProducto, selectedIDCarta, inputMode, deviceLab]);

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

    const handleQualityControl = (e: React.MouseEvent, formula: any) => {
        e.stopPropagation();
        navigate('/quality-control', {
            state: {
                standardFromFormula: {
                    l: parseFloat(formula.L || '0'),
                    a: parseFloat(formula.A || '0'),
                    b: parseFloat(formula.B || '0'),
                    name: formula.NOMBRE || 'Estándar'
                },
                idFormula: formula.id ? String(formula.id) : undefined,
                lote: formula.LOTE ? String(formula.LOTE) : undefined,
                formulaName: formula.NOMBRE || undefined,
                returnTo: '/standard-formulas',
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
                        onClick={() => setInputMode('manual')}
                        className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all border ${inputMode === 'manual'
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
                            handleDeviceCapture();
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

                {/* Manual Search Bar */}
                {inputMode === 'manual' ? (
                    <div className="relative mb-4">
                        <Search className="absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-500" />
                        <input
                            type="text"
                            placeholder="Buscar por nombre de color..."
                            className="w-full rounded-xl bg-slate-900 border border-slate-800 py-3 pr-4 pl-11 text-sm text-black focus:ring-2 focus:ring-[var(--accent-orange)]/30 focus:border-[var(--accent-orange)] outline-none transition-all"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                ) : (
                    <div className="mb-4 rounded-xl bg-slate-900 border border-slate-800 p-3 flex items-center justify-between gap-3">
                        {deviceLab ? (
                            <>
                                <div className="flex items-center gap-3 min-w-0">
                                    <div
                                        className="w-10 h-10 rounded-lg border border-slate-700 shrink-0"
                                        style={{ backgroundColor: labToHex(deviceLab.l, deviceLab.a, deviceLab.b) }}
                                    />
                                    <div className="text-xs text-slate-300 truncate">
                                        <span className="font-bold text-white block">Lectura del dispositivo</span>
                                        <span className="text-[11px] text-slate-400">
                                            L: {deviceLab.l.toFixed(1)} · a: {deviceLab.a.toFixed(1)} · b: {deviceLab.b.toFixed(1)}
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
                                    onClick={() => { setSelectedIDMarca(''); setSelectedIDProducto(''); setSelectedIDCarta(''); setSearchTerm(''); }}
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
                                        {f._deltaE !== undefined && (
                                            <span className="shrink-0 px-2 py-0.5 rounded-md bg-[#CC5200]/20 border border-[#CC5200]/40 text-[#CC5200] text-[10px] font-bold">
                                                ΔE {f._deltaE.toFixed(2)}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap gap-2 mb-3">
                                        {f.marca && <span className="formula-card__base-badge">{f.marca.NOMBRE}</span>}
                                        {f.producto && <span className="formula-card__code text-[8px]">{f.producto.PRODUCTO}</span>}
                                    </div>
                                    {(f.L !== undefined && f.L !== null || f.l !== undefined) && (
                                        <div className="formula-card__lab-row mb-3">
                                            <div className="formula-card__lab-item">
                                                <span className="formula-card__lab-label">L</span>
                                                <span className="formula-card__lab-value">{parseFloat(String(f.L ?? f.l)).toFixed(1)}</span>
                                            </div>
                                            <div className="formula-card__lab-divider" />
                                            <div className="formula-card__lab-item">
                                                <span className="formula-card__lab-label">a</span>
                                                <span className="formula-card__lab-value">{parseFloat(String(f.A ?? f.a ?? 0)).toFixed(1)}</span>
                                            </div>
                                            <div className="formula-card__lab-divider" />
                                            <div className="formula-card__lab-item">
                                                <span className="formula-card__lab-label">b</span>
                                                <span className="formula-card__lab-value">{parseFloat(String(f.B ?? f.b ?? 0)).toFixed(1)}</span>
                                            </div>
                                        </div>
                                    )}
                                    <button
                                        onClick={(e) => handleQualityControl(e, f)}
                                        className="formula-card__qc-btn w-full"
                                    >
                                        <ClipboardCheck className="h-3 w-3" />
                                        Control de Calidad
                                    </button>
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
            />
        </div>
    );
}
