import { motion, AnimatePresence } from 'motion/react';
import { X, Beaker, User, Calendar, Droplets, MessageSquare, ClipboardList, Activity, Loader2, FileText, AlertTriangle, Layers, ChevronDown, Check } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE_URL } from '../config';
import { deltaE2000 } from '../services/NixBluetoothService';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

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

interface DetalleFormulaProps {
    formula: any;
    isOpen: boolean;
    onClose: () => void;
    initialTab?: 'mezcla' | 'lab' | 'procesos' | 'obs' | 'fichatecnica' | 'fichaseguridad';
    deviceLab?: { l: number; a: number; b: number } | null;
    returnTo?: string;
    sourceFrom?: string;
}

// ── PdfTabContent — componente de nivel superior para identidad estable ───────
interface PdfTabContentProps {
    field: 'FICHATECNICA' | 'FICHASEGURIDAD';
    hasPdf: boolean;
    label: string;
    pdfBlobUrls: Record<string, string | null>;
    pdfLoading: Record<string, boolean>;
    pdfNumPages: Record<string, number>;
    pdfContainerWidth: number;
    containerRef: React.RefObject<HTMLDivElement | null>;
    onContainerResize: (width: number) => void;
    onPageCount: (field: string, count: number) => void;
    onLoadError: (field: string) => void;
}

export function PdfTabContent({
    field, hasPdf, label,
    pdfBlobUrls, pdfLoading, pdfNumPages,
    pdfContainerWidth, containerRef,
    onContainerResize, onPageCount, onLoadError
}: PdfTabContentProps) {
    useEffect(() => {
        if (!containerRef.current) return;
        const el = containerRef.current;
        const update = () => {
            const w = el.clientWidth - 32;
            onContainerResize(w > 800 ? 800 : w);
        };
        const obs = new ResizeObserver(update);
        obs.observe(el);
        update();
        return () => obs.disconnect();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    if (!hasPdf) return (
        <div className="flex flex-col items-center justify-center gap-3 py-24" style={{ color: 'var(--text-muted)' }}>
            <FileText className="w-12 h-12 opacity-20" />
            <p className="text-sm font-medium italic">Sin {label}</p>
        </div>
    );
    const blobUrl = pdfBlobUrls[field];
    const isLoading = pdfLoading[field];
    if (isLoading || blobUrl === undefined) return (
        <div className="flex items-center justify-center py-24">
            <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent-orange)' }} />
        </div>
    );
    if (blobUrl === null) return (
        <div className="flex flex-col items-center justify-center gap-3 py-24" style={{ color: 'var(--text-muted)' }}>
            <AlertTriangle className="w-8 h-8 text-red-400" />
            <p className="text-sm">Error al cargar el PDF</p>
        </div>
    );
    return (
        <Document
            file={blobUrl}
            onLoadSuccess={({ numPages }) => {
                console.log(`[PdfTabContent] "${field}" cargado — ${numPages} página(s)`);
                onPageCount(field, numPages);
            }}
            onLoadError={(err) => {
                console.log(`[PdfTabContent] Error al renderizar "${field}":`, err?.message || err);
                onLoadError(field);
            }}
            loading={<div className="flex flex-col items-center gap-3 mt-16"><Loader2 className="w-7 h-7 animate-spin" style={{ color: 'var(--accent-orange)' }} /></div>}
            error={<div className="flex flex-col items-center gap-3 mt-16"><AlertTriangle className="w-8 h-8 text-red-400" /><p className="text-sm" style={{ color: 'var(--text-muted)' }}>Error renderizando el documento.</p></div>}
        >
            {Array.from(new Array(pdfNumPages[field] || 0), (_, i) => (
                <div key={`page_${i + 1}`} className="mb-4 shadow-lg rounded overflow-hidden">
                    <Page
                        pageNumber={i + 1}
                        width={pdfContainerWidth}
                        renderTextLayer={false}
                        renderAnnotationLayer={false}
                        loading={<div className="animate-pulse bg-slate-700" style={{ width: pdfContainerWidth, height: 400 }} />}
                    />
                </div>
            ))}
        </Document>
    );
}

export default function DetalleFormula({ formula, isOpen, onClose, initialTab, deviceLab = null, returnTo = '/formulas', sourceFrom = 'formulas' }: DetalleFormulaProps) {
    const navigate = useNavigate();
    const [lotesPersonales, setLotesPersonales] = useState<any[]>([]);
    const [selectedLoteIndex, setSelectedLoteIndex] = useState<number>(0);
    const [isLoteModalOpen, setIsLoteModalOpen] = useState<boolean>(false);
    const [activeTab, setActiveTab] = useState<'mezcla' | 'lab' | 'procesos' | 'obs' | 'fichatecnica' | 'fichaseguridad'>(initialTab || 'mezcla');

    // Sincronizar activeTab cuando initialTab cambie o se abra el componente
    useEffect(() => {
        if (isOpen && initialTab) {
            setActiveTab(initialTab);
        }
    }, [isOpen, initialTab]);
    const [densities, setDensities] = useState<Record<string, number>>({});
    const [calculating, setCalculating] = useState(false);
    const [componentColors, setComponentColors] = useState<Record<string, any>>({});
    const [basePdfData, setBasePdfData] = useState<{ FICHATECNICA: boolean; FICHASEGURIDAD: boolean; ID: number | null }>({ FICHATECNICA: false, FICHASEGURIDAD: false, ID: null });
    const [pdfBlobUrls, setPdfBlobUrls] = useState<Record<string, string | null>>({});
    const [pdfLoading, setPdfLoading] = useState<Record<string, boolean>>({});
    const [pdfNumPages, setPdfNumPages] = useState<Record<string, number>>({});
    const [pdfContainerWidth, setPdfContainerWidth] = useState(600);
    const pdfContainerRef = useRef<HTMLDivElement>(null);
    const [isSuper, setIsSuper] = useState<boolean | null>(() => {
        try {
            const userDataStr = localStorage.getItem('userData');
            if (userDataStr) {
                const userData = JSON.parse(userDataStr);
                if (userData && typeof userData.issuper === 'boolean') {
                    return userData.issuper;
                }
            }
        } catch (e) {
            console.error("Error reading userData for isSuper", e);
        }
        return null;
    });

    const [liters, setLiters] = useState<string>(() => {
        const val = parseFloat(String(formula?.ENVASE ?? '1'));
        return !isNaN(val) && val > 0 ? String(val) : '1';
    });

    useEffect(() => {
        const val = parseFloat(String(formula?.ENVASE ?? '1'));
        setLiters(!isNaN(val) && val > 0 ? String(val) : '1');
    }, [formula]);

    useEffect(() => {
        if (!isOpen) return;
        setIsSuper(null);
        const token = localStorage.getItem('token');
        fetch(`${API_BASE_URL}/api/cliente`, {
            headers: { Authorization: `Bearer ${token}` }
        })
            .then(res => res.ok ? res.json() : null)
            .then(data => {
                console.log("[DetalleFormula] Datos de cliente recibidos:", data);
                if (data) {
                    const superUser = data.issuper === true;
                    console.log(`[DetalleFormula] Clasificación del cliente: ¿Es Superusuario (issuper)? ${superUser ? "SÍ (mostrar ingredientes)" : "NO (ocultar ingredientes)"}`);
                    setIsSuper(superUser);
                } else {
                    console.log("[DetalleFormula] No se recibieron datos de cliente. Definiendo issuper = false");
                    setIsSuper(false);
                }
            })
            .catch(err => {
                console.error("Error fetching client super status:", err);
                setIsSuper(false);
            });
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen || !formula) return;
        const formulaId = formula.ID || formula.id;
        if (!formulaId) return;

        const fetchLotes = async () => {
            console.log(`[DetalleFormula] Iniciando búsqueda de lotes para la fórmula ID: ${formulaId}, Nombre: ${formula.NOMBREFORMULA || formula.NOMBRE}`);
            try {
                const token = localStorage.getItem('token');
                const params = new URLSearchParams();
                if (formula.LOTE) params.append('lote', formula.LOTE);
                if (formula.CODIGO) params.append('codigo', formula.CODIGO);
                const queryStr = params.toString() ? `?${params.toString()}` : '';

                const url = `${API_BASE_URL}/api/formpersonaleslote/${formulaId}${queryStr}`;
                console.log(`[DetalleFormula] Haciendo petición a: ${url}`);
                const res = await fetch(url, {
                    headers: { Authorization: `Bearer ${token}` }
                });
                console.log(`[DetalleFormula] Respuesta HTTP recibida para lotes de la fórmula ${formulaId}: status ${res.status}`);
                if (res.ok) {
                    const data = await res.json();
                    console.log(`[DetalleFormula] Datos de lotes recuperados exitosamente: ${data.length} registros encontrados para la fórmula ${formulaId}`);
                    setLotesPersonales(data);
                    setSelectedLoteIndex(0);
                } else {
                    console.warn(`[DetalleFormula] Respuesta no OK al obtener lotes para la fórmula ${formulaId}: ${res.statusText}`);
                }
            } catch (err) {
                console.error(`[DetalleFormula] Error al hacer el fetch de lotes para la fórmula ${formulaId}:`, err);
            }
        };
        fetchLotes();
    }, [isOpen, formula]);

    useEffect(() => {
        if (!isOpen || !formula) return;

        const fetchData = async () => {
            setCalculating(true);
            const codes = new Set<string>();

            console.log("FORMULAPRODUCTO", formula, formula.producto)
            const baseCodeName = formula.RESERVA;
            const baseId = formula.RESERVA;
            const baseCodePersonal = formula.CBASE;

            if (baseCodeName) {
                codes.add(baseCodeName);
            } else {
                if (baseId) {
                    codes.add(baseId);
                } else {
                    if (baseCodePersonal) codes.add(baseCodePersonal);
                }
            }

            for (let i = 1; i <= 13; i++) {
                const cCode = formula[`C${i}`];
                if (cCode) codes.add(cCode);
            }
            for (let i = 1; i <= 6; i++) {
                const aCode = formula[`A${i}`];
                if (aCode) codes.add(aCode);
            }
            for (let i = 1; i <= 2; i++) {
                const bCode = formula[`B${i}`];
                if (bCode) codes.add(bCode);
            }

            try {
                const token = localStorage.getItem('token');

                const res = await fetch(`${API_BASE_URL}/api/componentes/densidades`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({ codigos: Array.from(codes) })
                });

                if (res.ok) {
                    const data = await res.json();
                    const densityMap: Record<string, number> = {};
                    data.forEach((item: any) => {
                        densityMap[item.CODIGO] = item.DENSIDAD || 1.0;
                    });
                    setDensities(densityMap);
                }

                const resCol = await fetch(`${API_BASE_URL}/api/componentes/colores`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({ codigos: Array.from(codes) })
                });

                if (resCol.ok) {
                    const colorData = await resCol.json();
                    const colorMap: Record<string, any> = {};
                    colorData.forEach((item: any) => {
                        colorMap[item.code] = item;
                    });
                    setComponentColors(colorMap);
                }
            } catch (err) {
                console.error("Error fetching component data:", err);
            } finally {
                setCalculating(false);
            }
        };

        fetchData();
    }, [isOpen, formula]);

    // ── Fetch base PDF fields when formula opens ─────────────────────────────
    useEffect(() => {
        if (!isOpen || !formula) return;

        // Resetear estado de PDFs al cambiar de fórmula
        setBasePdfData({ FICHATECNICA: false, FICHASEGURIDAD: false, ID: null });
        setPdfBlobUrls({});
        setPdfLoading({});
        setPdfNumPages({});

        // Usar misma lógica robusta de resolución de código de base que los cálculos de volumen:
        // priorizar RESERVA, luego CBASE, luego IDPRODUCTO
        const baseCode = formula.RESERVA || formula.CBASE || formula.IDPRODUCTO?.toString();
        if (!baseCode) {
            console.log('[DetalleFormula] No se encontró código de base en la fórmula (RESERVA/CBASE/IDPRODUCTO)');
            return;
        }

        const token = localStorage.getItem('token');
        const userDataStr = localStorage.getItem('userData');
        const userData = userDataStr ? JSON.parse(userDataStr) : null;
        const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (userData?.idcliente) headers['x-client-id'] = userData.idcliente.toString();

        console.log(`[DetalleFormula] Buscando base en tabla BASES por CODIGO="${baseCode}"`);

        fetch(`${API_BASE_URL}/api/bases?exactCode=${encodeURIComponent(baseCode)}&limit=1`, { headers })
            .then(r => r.ok ? r.json() : null)
            .then(data => {
                const record = data?.records?.[0];
                console.log(`[DetalleFormula] Base encontrada para código "${baseCode}":`, record);
                if (record) {
                    const hasFT = record.FICHATECNICA === true || !!record.FICHATECNICA;
                    const hasFS = record.FICHASEGURIDAD === true || !!record.FICHASEGURIDAD;
                    console.log(`[DetalleFormula] FICHATECNICA ${hasFT ? '\u2713 DISPONIBLE' : '\u2717 NO DISPONIBLE'}`);
                    console.log(`[DetalleFormula] FICHASEGURIDAD ${hasFS ? '\u2713 DISPONIBLE' : '\u2717 NO DISPONIBLE'}`);
                    console.log(`[DetalleFormula] basePdfData.ID = ${record.ID}`);
                    setBasePdfData({ FICHATECNICA: hasFT, FICHASEGURIDAD: hasFS, ID: record.ID });
                } else {
                    console.log(`[DetalleFormula] No se encontró registro de base para código "${baseCode}" — PDFs no disponibles`);
                    setBasePdfData({ FICHATECNICA: false, FICHASEGURIDAD: false, ID: null });
                }
            })
            .catch(err => {
                console.log(`[DetalleFormula] Error al buscar base para código "${baseCode}":`, err);
                setBasePdfData({ FICHATECNICA: false, FICHASEGURIDAD: false, ID: null });
            });
    }, [isOpen, formula]);

    // ── Disparar carga del PDF cuando se activa el tab o cuando llega el ID de la base ──
    useEffect(() => {
        if (!isOpen) return;
        const field = activeTab === 'fichatecnica' ? 'FICHATECNICA'
            : activeTab === 'fichaseguridad' ? 'FICHASEGURIDAD'
                : null;
        if (!field) return;
        if (!basePdfData.ID) return;
        const hasPdf = field === 'FICHATECNICA' ? basePdfData.FICHATECNICA : basePdfData.FICHASEGURIDAD;
        if (!hasPdf) return;
        if (pdfBlobUrls[field] !== undefined) return;
        if (pdfLoading[field]) return;

        console.log(`[DetalleFormula] Iniciando carga PDF para "${field}" (baseId=${basePdfData.ID})`);
        setPdfLoading(prev => ({ ...prev, [field]: true }));
        const token = localStorage.getItem('token');
        fetch(`${API_BASE_URL}/api/bases/${basePdfData.ID}/pdf/${field}`, {
            headers: { Authorization: `Bearer ${token}` },
        })
            .then(r => {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.blob();
            })
            .then(blob => {
                console.log(`[DetalleFormula] PDF "${field}" recibido (${blob.size} bytes)`);
                setPdfBlobUrls(prev => ({ ...prev, [field]: URL.createObjectURL(blob) }));
            })
            .catch(err => {
                console.error(`[DetalleFormula] Error cargando PDF "${field}":`, err.message);
                setPdfBlobUrls(prev => ({ ...prev, [field]: null }));
            })
            .finally(() => {
                setPdfLoading(prev => ({ ...prev, [field]: false }));
            });
    }, [isOpen, activeTab, basePdfData.ID, basePdfData.FICHATECNICA, basePdfData.FICHASEGURIDAD]);

    if (!formula) return null;

    const getColorStyle = (code: string): React.CSSProperties => {
        const cc = componentColors[code];
        if (!cc) return { backgroundColor: '#555555' };
        if (cc.isBase && cc.baseType === 'transparent') {
            return {
                backgroundColor: '#ffffff',
                backgroundImage: 'linear-gradient(45deg, #aaa 25%, transparent 25%), linear-gradient(-45deg, #aaa 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #aaa 75%), linear-gradient(-45deg, transparent 75%, #aaa 75%)',
                backgroundSize: '8px 8px',
                backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0px',
            };
        }
        if (cc.isBase && cc.baseType === 'white') {
            return { backgroundColor: '#ffffff' };
        }
        return { backgroundColor: cc.rgb || '#555555' };
    };

    const formatDateParts = (dateStr: string) => {
        if (!dateStr) return { date: '', time: '' };
        try {
            const d = new Date(dateStr);
            if (isNaN(d.getTime())) return { date: dateStr, time: '' };
            return {
                date: d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }),
                time: d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: true })
            };
        } catch {
            return { date: dateStr, time: '' };
        }
    };

    const formatDate = (dateStr: string) => {
        if (!dateStr) return '';
        try {
            const d = new Date(dateStr);
            if (isNaN(d.getTime())) return dateStr;
            return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
        } catch {
            return dateStr;
        }
    };

    // --- CÁLCULOS DE VOLUMEN Y DENSIDAD ---
    const rawIngredients: any[] = [];
    console.log("DENSIDADES DE TODOS LOS ELEMENTOS", densities)
    const baseCodeName = formula.RESERVA;
    const baseId = formula.IDPRODUCTO?.toString();
    const baseCodePersonal = formula.CBASE;

    const baseCode = (baseCodeName && densities[baseCodeName]) ? baseCodeName :
        (baseId && densities[baseId]) ? baseId :
            (baseCodePersonal && densities[baseCodePersonal]) ? baseCodePersonal :
                (baseCodeName || baseCodePersonal || baseId);

    const baseMass = parseFloat(formula.BASE || formula.QBASE || '0');
    console.log("FORMULARECIBIDA", formula);
    console.log("BASE RECIBIDA", baseCode, baseMass);
    if (baseCode && baseMass > 0) {
        rawIngredients.push({ code: baseCode, mass: baseMass, type: 'BASE' });
    }

    for (let i = 1; i <= 13; i++) {
        const code = formula[`C${i}`];
        const mass = parseFloat(formula[`Q${i}`] || '0');
        if (code && mass > 0) {
            rawIngredients.push({ code, mass, type: 'COLORANTE' });
        }
    }
    for (let i = 1; i <= 6; i++) {
        const code = formula[`A${i}`];
        const mass = parseFloat(formula[`AQ${i}`] || '0');
        if (code && mass > 0) {
            rawIngredients.push({ code, mass, type: 'ADITIVO A' });
        }
    }
    for (let i = 1; i <= 2; i++) {
        const code = formula[`B${i}`];
        const mass = parseFloat(formula[`BQ${i}`] || '0');
        if (code && mass > 0) {
            rawIngredients.push({ code, mass, type: 'ADITIVO B' });
        }
    }

    let totalRawMass = 0;
    let totalRawVolume = 0;

    const totalMass = rawIngredients.reduce((accumulator, ing) => {
        return accumulator + (ing.mass || 0);
    }, 0);

    if (rawIngredients.length > 0) {
        rawIngredients[0].mass = 1000 - (totalMass - baseMass);
    }

    const ingredientsWithPhysics = rawIngredients.map((ing, index) => {
        const rho = densities[ing.code] || 1.0;
        const vol = ing.mass / rho;
        totalRawMass += ing.mass;
        totalRawVolume += vol;
        return { ...ing, rho, vol };
    });

    const calculatedMixtureDensity = totalRawVolume > 0 ? (totalRawMass / totalRawVolume) : 1.0;
    const volumeFactor = calculatedMixtureDensity;

    const parsedLiters = parseFloat(liters);
    const litersFactor = isSuper && !isNaN(parsedLiters) && parsedLiters >= 0 ? parsedLiters : 1;

    let finalMassSum = 0;
    const processedIngredients = ingredientsWithPhysics.map(ing => {
        const baseVol = ing.mass * volumeFactor;
        const finalVol = baseVol * litersFactor;
        finalMassSum += finalVol;
        return {
            ...ing,
            ml: finalVol,
            grams: ing.mass * litersFactor,
            percentage: (baseVol / 10)
        };
    });

    const mixtureDensityDisplay = totalRawVolume > 0
        ? (litersFactor > 0 ? (finalMassSum / (1000 * litersFactor)) : calculatedMixtureDensity)
        : calculatedMixtureDensity;

    // Lista efectiva de lotes: lotes desde la tabla formpersonaleslote o lote propio de la fórmula si existe
    const effectiveLotes = (lotesPersonales && lotesPersonales.length > 0)
        ? lotesPersonales
        : (formula.LOTE ? [{
            LOTE: formula.LOTE,
            FECHA: formula.FECHA || formula.FECHACREADA || null,
            LO: formula.LO,
            AO: formula.AO,
            BO: formula.BO,
            DELTA: formula.DELTA
        }] : []);

    const latestLote = effectiveLotes.length > 0 ? effectiveLotes[0]?.LOTE : null;

    // Colorimetría: lote seleccionado o datos base de la fórmula
    const activeLote = effectiveLotes.length > 0
        ? effectiveLotes[selectedLoteIndex] || effectiveLotes[0]
        : null;

    // Patrón: si hay lote activo usa activeLote.LO/AO/BO; si no hay lotes (desde Formulas), usa formula.L/A/B
    const currentLO = activeLote ? (activeLote.LO ?? '0') : (formula.L ?? '0');
    const currentAO = activeLote ? (activeLote.AO ?? '0') : (formula.A ?? '0');
    const currentBO = activeLote ? (activeLote.BO ?? '0') : (formula.B ?? '0');

    // Muestra: si hay lote activo usa activeLote.L/A/B; si no hay lotes (desde Formulas), usa formula.LO/AO/BO
    const currentL = activeLote ? (activeLote.L ?? '0') : (formula.LO ?? '0');
    const currentA = activeLote ? (activeLote.A ?? '0') : (formula.AO ?? '0');
    const currentB = activeLote ? (activeLote.B ?? '0') : (formula.BO ?? '0');

    const pickLabVal = (primary: any, fallback: any) =>
        primary != null && primary !== '' && primary !== '0'
            ? primary
            : (fallback != null && fallback !== '' ? fallback : '0');

    // Valores efectivos de Patrón y Muestra (si viene deviceLab, Patrón = deviceLab y Muestra = fórmula)
    const effectivePatternL = deviceLab ? deviceLab.l : parseFloat(currentLO);
    const effectivePatternA = deviceLab ? deviceLab.a : parseFloat(currentAO);
    const effectivePatternB = deviceLab ? deviceLab.b : parseFloat(currentBO);

    const effectiveSampleL = deviceLab ? parseFloat(pickLabVal(currentL, currentLO)) : parseFloat(currentL);
    const effectiveSampleA = deviceLab ? parseFloat(pickLabVal(currentA, currentAO)) : parseFloat(currentA);
    const effectiveSampleB = deviceLab ? parseFloat(pickLabVal(currentB, currentBO)) : parseFloat(currentB);

    // Diferenciales CIELAB (Muestra - Patrón)
    const diffL = effectiveSampleL - effectivePatternL;
    const diffA = effectiveSampleA - effectivePatternA;
    const diffB = effectiveSampleB - effectivePatternB;

    // Variación Delta E: si hay deviceLab se recalcula con CIE 2000; si no, usa el del lote/fórmula o CIE 2000
    const currentDelta = deviceLab
        ? deltaE2000(
            effectivePatternL, effectivePatternA, effectivePatternB,
            effectiveSampleL, effectiveSampleA, effectiveSampleB
        )
        : (activeLote?.DELTA !== undefined && activeLote?.DELTA !== null && activeLote?.DELTA !== ''
            ? parseFloat(activeLote.DELTA)
            : (formula.DELTA !== undefined && formula.DELTA !== null && formula.DELTA !== ''
                ? parseFloat(formula.DELTA)
                : deltaE2000(
                    effectivePatternL, effectivePatternA, effectivePatternB,
                    effectiveSampleL, effectiveSampleA, effectiveSampleB
                )));

    const handleQualityControlCurrentLote = () => {
        // Patrón: valores de referencia del lote o de la fórmula (currentLO, currentAO, currentBO)
        if (deviceLab) {
            const stdL = effectivePatternL;
            const stdA = effectivePatternA;
            const stdB = effectivePatternB;

            const smpL = effectiveSampleL;
            const smpA = effectiveSampleA;
            const smpB = effectiveSampleB;

            const loteVal = activeLote?.LOTE || formula.LOTE;
            const loteNombre = loteVal ? String(loteVal) : undefined;
            const nombreFormula = formula.NOMBREFORMULA || formula.NOMBRE;

            const payloadNav = {
                standardFromFormula: {
                    l: stdL,
                    a: stdA,
                    b: stdB,
                    name: 'Lectura del dispositivo'
                },
                sampleFromQC: {
                    l: smpL,
                    a: smpA,
                    b: smpB,
                    hex: labToHex(smpL, smpA, smpB),
                    name: loteNombre
                        ? `${nombreFormula || 'Muestra'} - Lote ${loteNombre}`
                        : (nombreFormula || 'Muestra')
                },
                idFormula: activeLote?.IDFORMULA || formula.IDFORMULA || formula.ID ? String(activeLote?.IDFORMULA || formula.IDFORMULA || formula.ID) : undefined,
                lote: loteNombre,
                formulaName: nombreFormula || undefined,
                returnTo,
                sourceFrom,
                returnToDetail: true,
                formulaData: formula,
                initialTab: 'lab'
            };

            onClose();
            navigate('/quality-control', {
                state: payloadNav
            });
            return;
        }

        let stdL = currentLO != null && currentLO !== '' ? parseFloat(String(currentLO)) : NaN;
        let stdA = currentAO != null && currentAO !== '' ? parseFloat(String(currentAO)) : NaN;
        let stdB = currentBO != null && currentBO !== '' ? parseFloat(String(currentBO)) : NaN;

        // Muestra (Fórmula medida): valores de la medición (currentL, currentA, currentB)
        let smpL = currentL != null && currentL !== '' ? parseFloat(String(currentL)) : NaN;
        let smpA = currentA != null && currentA !== '' ? parseFloat(String(currentA)) : NaN;
        let smpB = currentB != null && currentB !== '' ? parseFloat(String(currentB)) : NaN;

        // Deltas de la fórmula o calculados
        const hasDeltaL = activeLote?.DELTAL != null && activeLote?.DELTAL !== ''
            ? true
            : (formula.DELTAL != null && formula.DELTAL !== '');
        const hasDeltaA = activeLote?.DELTAA != null && activeLote?.DELTAA !== ''
            ? true
            : (formula.DELTAA != null && formula.DELTAA !== '');
        const hasDeltaB = activeLote?.DELTAB != null && activeLote?.DELTAB !== ''
            ? true
            : (formula.DELTAB != null && formula.DELTAB !== '');

        const dL = hasDeltaL
            ? parseFloat(activeLote?.DELTAL ?? formula.DELTAL)
            : (!isNaN(smpL) && !isNaN(stdL) ? smpL - stdL : 0);
        const dA = hasDeltaA
            ? parseFloat(activeLote?.DELTAA ?? formula.DELTAA)
            : (!isNaN(smpA) && !isNaN(stdA) ? smpA - stdA : 0);
        const dB = hasDeltaB
            ? parseFloat(activeLote?.DELTAB ?? formula.DELTAB)
            : (!isNaN(smpB) && !isNaN(stdB) ? smpB - stdB : 0);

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

        if (isNaN(smpL)) smpL = stdL + dL;
        if (isNaN(smpA)) smpA = stdA + dA;
        if (isNaN(smpB)) smpB = stdB + dB;

        const loteVal = activeLote?.LOTE || formula.LOTE;
        const loteNombre = loteVal ? String(loteVal) : undefined;
        const nombreFormula = formula.NOMBREFORMULA || formula.NOMBRE;

        const payloadNav = {
            standardFromFormula: {
                l: stdL,
                a: stdA,
                b: stdB,
                name: loteNombre ? `${nombreFormula || 'Muestra'} - Lote ${loteNombre}` : (nombreFormula || 'Patrón de Muestra')
            },
            sampleFromQC: {
                l: smpL,
                a: smpA,
                b: smpB,
                hex: labToHex(smpL, smpA, smpB),
                name: loteNombre
                    ? `${nombreFormula || 'Muestra'} - Lote ${loteNombre}`
                    : (nombreFormula ? `${nombreFormula} (Muestra)` : 'Muestra')
            },
            idFormula: activeLote?.IDFORMULA || formula.IDFORMULA || formula.ID ? String(activeLote?.IDFORMULA || formula.IDFORMULA || formula.ID) : undefined,
            lote: loteNombre,
            formulaName: nombreFormula || undefined,
            returnTo,
            sourceFrom,
            returnToDetail: true,
            formulaData: formula,
            initialTab: 'lab'
        };

        onClose();
        navigate('/quality-control', {
            state: payloadNav
        });
    };

    const processes = [
        { id: 1, text: formula.PROCESOS },
        { id: 2, text: formula.PROCESOS2 },
        { id: 3, text: formula.PROCESOS3 },
        { id: 4, text: formula.PROCESOS4 },
    ].filter(p => p.text);

    const formulaHex = getFormulaColor(formula);

    // Tab config
    const tabs = [
        { id: 'mezcla', label: 'Muestra', icon: Droplets },
        { id: 'lab', label: 'Colorimetría', icon: Activity },
        ...(isSuper ? [
            { id: 'procesos', label: 'Procesos', icon: ClipboardList },
            { id: 'obs', label: 'Notas', icon: MessageSquare },
        ] : []),
        { id: 'fichatecnica', label: 'F. Técnica', icon: FileText },
        { id: 'fichaseguridad', label: 'F. Seguridad', icon: AlertTriangle },
    ];


    return (
        <AnimatePresence>
            {isOpen && (
                <>
                    {/* ── Backdrop ── */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={onClose}
                        className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-md"
                    />

                    {/* ── Drawer ── */}
                    <motion.div
                        initial={{ y: '100%' }}
                        animate={{ y: 0 }}
                        exit={{ y: '100%' }}
                        transition={{ type: 'spring', damping: 28, stiffness: 220 }}
                        className="fixed inset-x-0 bottom-0 z-[70] h-[94vh] w-full overflow-hidden rounded-t-[2.5rem] shadow-2xl flex flex-col"
                        style={{ backgroundColor: 'var(--bg-app)', borderTop: '1px solid var(--border-card)' }}
                    >
                        {/* ── Drag Handle ── */}
                        <div className="flex justify-center pt-3 pb-1 flex-shrink-0">
                            <div className="h-1 w-14 rounded-full" style={{ backgroundColor: 'var(--drag-handle)' }} />
                        </div>

                        {/* ── Header ── */}
                        <div
                            className="flex-shrink-0 px-4 sm:px-6 pt-2 pb-4"
                            style={{ borderBottom: '1px solid var(--border-card)' }}
                        >
                            {/* Top row: color swatch + title + close */}
                            <div className="flex items-start justify-between mb-3 gap-3">
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                    {/* Color swatch */}
                                    <div
                                        className="h-12 w-12 rounded-2xl flex-shrink-0 overflow-hidden shadow-lg"
                                        style={{
                                            backgroundColor: formulaHex
                                        }}
                                    >
                                        <div className="h-full w-full" />
                                    </div>

                                    {/* Title block */}
                                    <div className="min-w-0 flex-1">
                                        <h2
                                            className="text-lg sm:text-xl font-black leading-tight truncate"
                                            style={{ color: 'var(--text-primary)' }}
                                        >
                                            {formula.NOMBREFORMULA}
                                        </h2>
                                        <div className="flex flex-wrap items-center gap-2 mt-1">
                                            {/* Código badge — naranja acento */}
                                            <span
                                                className="text-[9px] sm:text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md"
                                                style={{
                                                    color: 'var(--accent-orange)',
                                                    backgroundColor: 'rgba(184,93,0,0.12)',
                                                    border: '1px solid rgba(184,93,0,0.25)'
                                                }}
                                            >
                                                {formula.CODIGO || 'SIN CÓDIGO'}
                                            </span>
                                            {/* Densidad badge */}
                                            {mixtureDensityDisplay > 0 && (
                                                <span
                                                    className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-md"
                                                    style={{
                                                        color: 'var(--text-muted)',
                                                        backgroundColor: 'var(--bg-close-btn)',
                                                        border: '1px solid var(--border-close-btn)'
                                                    }}
                                                >
                                                    ρ {mixtureDensityDisplay.toFixed(4)}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Close button */}
                                <button
                                    onClick={onClose}
                                    className="flex-shrink-0 h-9 w-9 flex items-center justify-center rounded-full transition-all duration-200 active:scale-90 close-btn"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            {/* ── Info Chips ── */}
                            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 sm:mx-0 px-4 sm:px-0 pb-0.5">
                                {/* Cliente */}
                                <div
                                    className="flex-shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-xl"
                                    style={{
                                        backgroundColor: 'var(--bg-ingredient-card)',
                                        border: '1px solid var(--border-ingredient-card)'
                                    }}
                                >
                                    <User className="h-3 w-3 flex-shrink-0" style={{ color: 'var(--accent-color)' }} />
                                    <p
                                        className="text-[9px] sm:text-[10px] font-bold truncate max-w-[100px] sm:max-w-[130px]"
                                        style={{ color: 'var(--text-primary)' }}
                                    >
                                        {formula.NOMBRECLI || 'N/A'}
                                    </p>
                                </div>
                                {/* Fecha */}
                                <div
                                    className="flex-shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-xl"
                                    style={{
                                        backgroundColor: 'var(--bg-ingredient-card)',
                                        border: '1px solid var(--border-ingredient-card)'
                                    }}
                                >
                                    <Calendar className="h-3 w-3 flex-shrink-0 text-emerald-400" />
                                    <p
                                        className="text-[9px] sm:text-[10px] font-bold whitespace-nowrap"
                                        style={{ color: 'var(--text-primary)' }}
                                    >
                                        {formatDate(formula.FECHA)}
                                    </p>
                                </div>
                                {/* Cantidad */}
                                <div
                                    className="flex-shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-xl"
                                    style={{
                                        backgroundColor: 'var(--bg-ingredient-card)',
                                        border: '1px solid var(--border-ingredient-card)'
                                    }}
                                >
                                    <Beaker className="h-3 w-3 flex-shrink-0" style={{ color: 'var(--accent-orange)' }} />
                                    <p
                                        className="text-[9px] sm:text-[10px] font-bold whitespace-nowrap"
                                        style={{ color: 'var(--text-primary)' }}
                                    >
                                        {formula.CANTIDAD || '0'} {formula.UNIDAD || 'LT'}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* ── Navigation Tabs ── */}
                        <div
                            className="flex-shrink-0 flex px-4 pb-2 sm:px-6 gap-1 overflow-x-auto no-scrollbar"
                            style={{
                                backgroundColor: 'var(--bg-tabs-nav)',
                                borderBottom: '1px solid var(--border-card)'
                            }}
                        >
                            {tabs.map((tab) => {
                                const isActive = activeTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        onClick={() => setActiveTab(tab.id as any)}
                                        className="flex items-center gap-1.5 py-3.5 px-1 border-b-2 transition-all duration-200 whitespace-nowrap flex-shrink-0"
                                        style={{
                                            borderBottomColor: isActive ? 'var(--accent-orange)' : 'transparent',
                                            color: isActive ? 'var(--text-primary)' : 'var(--text-muted)',
                                            fontWeight: isActive ? '700' : '500',
                                            marginRight: '16px'
                                        }}
                                    >
                                        <tab.icon
                                            className="h-3.5 w-3.5 transition-colors duration-200"
                                            style={{ color: isActive ? 'var(--accent-orange)' : 'var(--text-muted)' }}
                                        />
                                        <span className="text-[10px] uppercase tracking-widest">{tab.label}</span>
                                    </button>
                                );
                            })}
                        </div>

                        {/* ── Content Area ── */}
                        <div className="flex-grow overflow-y-auto" style={{ backgroundColor: 'var(--bg-app)' }}>

                            {/* ══ TAB: FÓRMULA ══ */}
                            {activeTab === 'mezcla' && (
                                <div className="p-4 sm:p-6 space-y-4">

                                    {/* Calculating indicator */}
                                    {calculating && (
                                        <motion.div
                                            initial={{ opacity: 0, y: -8 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            className="flex items-center gap-3 p-3 rounded-xl"
                                            style={{
                                                backgroundColor: 'rgba(184,93,0,0.08)',
                                                border: '1px solid rgba(184,93,0,0.2)'
                                            }}
                                        >
                                            <div
                                                className="h-4 w-4 rounded-full border-2 border-t-transparent animate-spin flex-shrink-0"
                                                style={{ borderColor: 'var(--accent-orange)', borderTopColor: 'transparent' }}
                                            />
                                            <p
                                                className="text-[10px] font-bold uppercase tracking-widest"
                                                style={{ color: 'var(--accent-orange)' }}
                                            >
                                                Calculando densidades y volumen...
                                            </p>
                                        </motion.div>
                                    )}

                                    {/* Metadatos de la Fórmula: Producto, Carta, Sustrato, Viscosidad, Proyecto, Último Lote */}
                                    <div className="grid grid-cols-2 gap-3 mb-6">
                                        {[
                                            { label: 'Producto', value: formula.PRODUCTO, showAlways: true },
                                            { label: 'Carta', value: formula.carta?.CARTA || formula.CARTA, showAlways: true },
                                            { label: 'Sustrato', value: formula.SUSTRATO, showAlways: true },
                                            { label: 'Último Lote', value: latestLote, showAlways: false },
                                            { label: 'Viscosidad', value: formula.VISCOSIDAD, showAlways: false },
                                            { label: 'Proyecto', value: formula.PROYECTO, showAlways: false }
                                        ]
                                            .filter(item => item.showAlways || (item.value !== undefined && item.value !== null && String(item.value).trim() !== ''))
                                            .map(({ label, value }) => (
                                                <div
                                                    key={label}
                                                    className="p-4 rounded-xl"
                                                    style={{
                                                        backgroundColor: 'var(--bg-ingredient-card)',
                                                        border: '1px solid var(--border-ingredient-card)'
                                                    }}
                                                >
                                                    <p
                                                        className="text-[9px] font-bold uppercase tracking-widest mb-1"
                                                        style={{ color: 'var(--text-muted)' }}
                                                    >
                                                        {label}
                                                    </p>
                                                    <p
                                                        className="text-xs font-medium truncate"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {value || 'N/A'}
                                                    </p>
                                                </div>
                                            ))}
                                    </div>

                                    {/* Lotes de Fórmula Personal */}
                                    {formula.NOMBREFORMULA && lotesPersonales && lotesPersonales.length > 0 && (
                                        <div className="mb-6 space-y-3">
                                            <h3 className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>Historial de Lotes</h3>
                                            <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--border-ingredient-card)', backgroundColor: 'var(--bg-ingredient-card)' }}>
                                                <table className="w-full text-left text-xs">
                                                    <thead className="bg-black/20" style={{ color: 'var(--text-muted)' }}>
                                                        <tr>
                                                            <th className="px-1 py-3 text-center font-semibold">Lote</th>
                                                            <th className="px-2 py-3 text-center font-semibold">L*</th>
                                                            <th className="px-2 py-3 text-center font-semibold">a*</th>
                                                            <th className="px-2 py-3 text-center font-semibold">b*</th>
                                                            <th className="px-2 py-3 text-center font-semibold w-1 whitespace-nowrap">Acción</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {(() => {
                                                            const lote = lotesPersonales[selectedLoteIndex] || lotesPersonales[0];
                                                            return (
                                                                <tr className="transition-colors hover:bg-white/5 border-b last:border-b-0" style={{ color: 'var(--text-secondary)', borderColor: 'var(--border-ingredient-card)' }}>
                                                                    <td className="px-1 py-3">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setIsLoteModalOpen(true)}
                                                                            className="w-full max-w-[180px] flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors hover:brightness-110 cursor-pointer"
                                                                            style={{
                                                                                backgroundColor: 'var(--bg-input, rgba(0,0,0,0.25))',
                                                                                color: 'var(--text-primary)',
                                                                                border: '1px solid var(--border-ingredient-card)'
                                                                            }}
                                                                        >
                                                                            <span className="truncate">{lote.LOTE}</span>
                                                                            <ChevronDown size={14} className="flex-shrink-0 opacity-70" />
                                                                        </button>
                                                                        {(() => {
                                                                            const { date, time } = formatDateParts(lote.FECHA);
                                                                            return (
                                                                                <div className="flex items-center justify-between gap-2 mt-1.5 max-w-[180px]">
                                                                                    <div className="flex flex-col text-[10px] opacity-60 leading-tight">
                                                                                        <span>{date}</span>
                                                                                        {time && <span>{time}</span>}
                                                                                    </div>
                                                                                    <div className="flex flex-col items-center justify-center text-center font-bold font-mono leading-tight" style={{ color: parseFloat(lote.DELTA || '0') < 1 ? '#34d399' : '#f87171' }}>
                                                                                        <span className="text-[9px] opacity-80">ΔE</span>
                                                                                        <span className="text-[10px]">{parseFloat(lote.DELTA || '0').toFixed(2)}</span>
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })()}
                                                                    </td>
                                                                    <td className="px-2 py-3 font-mono">{parseFloat(lote.LO || '0').toFixed(1)}</td>
                                                                    <td className="px-2 py-3 font-mono">{parseFloat(lote.AO || '0').toFixed(1)}</td>
                                                                    <td className="px-2 py-3 font-mono">{parseFloat(lote.BO || '0').toFixed(1)}</td>
                                                                    <td className="px-2 py-3 text-center whitespace-nowrap">
                                                                        <button
                                                                            onClick={() => {
                                                                                onClose();
                                                                                navigate('/quality-control', {
                                                                                    state: {
                                                                                        standardFromFormula: {
                                                                                            l: parseFloat(lote.LO || '0'),
                                                                                            a: parseFloat(lote.AO || '0'),
                                                                                            b: parseFloat(lote.BO || '0'),
                                                                                            name: `${formula.NOMBREFORMULA} - Lote ${lote.LOTE}`
                                                                                        },
                                                                                        idFormula: lote.IDFORMULA || formula.IDFORMULA || formula.ID ? String(lote.IDFORMULA || formula.IDFORMULA || formula.ID) : undefined,
                                                                                        lote: lote.LOTE || formula.LOTE ? String(lote.LOTE || formula.LOTE) : undefined,
                                                                                        formulaName: formula.NOMBREFORMULA || undefined,
                                                                                        returnTo: '/formulas',
                                                                                        sourceFrom: 'formulas',
                                                                                        returnToDetail: true,
                                                                                        formulaData: formula,
                                                                                        initialTab: 'mezcla'
                                                                                    }
                                                                                });
                                                                            }}
                                                                            className="bg-[#CC5200] hover:bg-[#b84a00] text-white px-3 py-1.5 rounded-lg font-bold text-[10px] tracking-wider transition-colors"
                                                                        >
                                                                            QC
                                                                        </button>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })()}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    )}

                                    {isSuper === null ? (
                                        <div className="flex justify-center py-10">
                                            <div className="formula-spinner formula-spinner--sm"></div>
                                        </div>
                                    ) : isSuper === false ? null : (
                                        <>
                                            {/* Cantidad en Litros */}
                                            <div
                                                className="p-4 rounded-2xl flex items-center justify-between gap-4"
                                                style={{
                                                    backgroundColor: 'var(--bg-ingredient-card)',
                                                    border: '1px solid var(--border-ingredient-card)'
                                                }}
                                            >
                                                <label
                                                    htmlFor="formula-liters-input"
                                                    className="text-[10px] font-bold uppercase tracking-widest"
                                                    style={{ color: 'var(--text-muted)' }}
                                                >
                                                    Cantidad (Litros)
                                                </label>
                                                <div className="flex items-center gap-2">
                                                    <input
                                                        id="formula-liters-input"
                                                        type="number"
                                                        min="0"
                                                        step="0.1"
                                                        enterKeyHint="done"
                                                        value={liters}
                                                        onChange={(e) => setLiters(e.target.value)}
                                                        onFocus={(e) => e.target.select()}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') {
                                                                e.currentTarget.blur();
                                                            }
                                                        }}
                                                        className="w-24 px-3 py-1.5 rounded-xl text-right font-mono font-bold text-sm focus:outline-none focus:ring-2 focus:ring-[#CC5200]/50"
                                                        style={{
                                                            backgroundColor: 'var(--bg-primary)',
                                                            color: 'var(--text-primary)',
                                                            border: '1px solid var(--border-ingredient-card)'
                                                        }}
                                                    />
                                                    <span className="text-xs font-bold uppercase" style={{ color: 'var(--text-muted)' }}>
                                                        LT
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Column headers */}
                                            <div
                                                className="flex items-center justify-between px-2"
                                                style={{ color: 'var(--text-muted)' }}
                                            >
                                                <span className="text-[9px] font-bold uppercase tracking-[0.15em]">Componente | ρ</span>
                                                <div className="flex gap-6 flex-shrink-0">
                                                    <span className="text-[9px] font-bold uppercase tracking-[0.15em]">ml</span>
                                                    <span className="text-[9px] font-bold uppercase tracking-[0.15em] w-14 text-right">g</span>
                                                </div>
                                            </div>

                                            {/* Ingredient rows */}
                                            <div className="space-y-2">
                                                {processedIngredients.map((item, index) => {
                                                    const isBase = item.type === 'BASE';
                                                    return (
                                                        <motion.div
                                                            key={index}
                                                            initial={{ opacity: 0, x: -8 }}
                                                            animate={{ opacity: 1, x: 0 }}
                                                            transition={{ delay: index * 0.04 }}
                                                            className="flex items-center justify-between p-3.5 rounded-2xl transition-all duration-200"
                                                            style={{
                                                                backgroundColor: isBase
                                                                    ? 'var(--bg-base-card)'
                                                                    : 'var(--bg-ingredient-card)',
                                                                border: isBase
                                                                    ? 'var(--border-base-card)'
                                                                    : 'var(--border-ingredient-card)',
                                                                boxShadow: isBase
                                                                    ? '0 4px 20px rgba(184,93,0,0.05)'
                                                                    : 'none'
                                                            }}
                                                        >
                                                            <div className="flex items-center gap-3 min-w-0 flex-1">
                                                                {/* Color Swatch */}
                                                                <div
                                                                    className="h-9 w-9 rounded-xl flex-shrink-0 shadow-inner border border-white/10"
                                                                    style={getColorStyle(item.code)}
                                                                />
                                                                {/* Info */}
                                                                <div className="min-w-0">
                                                                    <p
                                                                        className="text-sm font-bold tracking-tight truncate"
                                                                        style={{ color: 'var(--text-primary)' }}
                                                                    >
                                                                        {item.code}
                                                                    </p>
                                                                    <div className="flex items-center gap-2 flex-wrap mt-0.5">
                                                                        <span
                                                                            className="text-[9px] font-bold uppercase tracking-wider"
                                                                            style={{ color: 'var(--text-muted)' }}
                                                                        >
                                                                            {item.type} · ρ {item.rho.toFixed(3)}
                                                                        </span>
                                                                        <span style={{ color: 'var(--border-ingredient-card)', fontSize: '8px' }}>•</span>
                                                                        <span className="text-[9px] font-bold uppercase text-blue-400">
                                                                            {item.percentage.toFixed(2)}%
                                                                        </span>
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            {/* Values */}
                                                            <div className="text-right flex items-center gap-4 flex-shrink-0 ml-2">
                                                                <div>
                                                                    <p
                                                                        className="text-base sm:text-lg font-mono font-black"
                                                                        style={{ color: isBase ? 'var(--accent-orange)' : 'var(--text-primary)' }}
                                                                    >
                                                                        {item.ml.toFixed(2)}
                                                                    </p>
                                                                </div>
                                                                <div className="w-14">
                                                                    <p
                                                                        className="text-xs sm:text-sm font-mono font-bold"
                                                                        style={{ color: 'var(--text-muted)' }}
                                                                    >
                                                                        {item.grams.toFixed(1)}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                        </motion.div>
                                                    );
                                                })}
                                            </div>
                                        </>
                                    )}

                                    {/* ── Totales ── */}
                                    <div className="pt-1 space-y-3">
                                        {/* Totals card */}
                                        {isSuper && (
                                            <div
                                                className="p-5 rounded-2xl space-y-3"
                                                style={{
                                                    backgroundColor: 'var(--bg-ingredient-card)',
                                                    border: '1px solid var(--border-ingredient-card)'
                                                }}
                                            >
                                                {/* Top accent line */}
                                                <div
                                                    className="h-0.5 w-full rounded-full -mt-1 mb-3"
                                                    style={{ background: 'linear-gradient(to right, var(--accent-orange), rgba(184,93,0,0.1))' }}
                                                />
                                                <div className="flex items-center justify-between">
                                                    <span
                                                        className="text-[10px] font-bold uppercase tracking-widest"
                                                        style={{ color: 'var(--text-muted)' }}
                                                    >
                                                        Masa Total
                                                    </span>
                                                    <span
                                                        className="text-lg font-mono font-bold"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {finalMassSum.toFixed(1)}
                                                        <span
                                                            className="text-xs font-bold ml-1"
                                                            style={{ color: 'var(--text-muted)' }}
                                                        >
                                                            g
                                                        </span>
                                                    </span>
                                                </div>
                                                <div
                                                    className="h-px w-full"
                                                    style={{ backgroundColor: 'var(--border-ingredient-card)' }}
                                                />
                                            </div>
                                        )}

                                    </div>
                                </div>
                            )}

                            {/* ══ TAB: COLORIMETRÍA ══ */}
                            {activeTab === 'lab' && (
                                <div className="p-4 sm:p-6 space-y-5">

                                    {/* Selector de Lote para Colorimetría */}
                                    <div
                                        className="p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                        style={{
                                            backgroundColor: 'var(--bg-ingredient-card)',
                                            borderColor: 'var(--border-ingredient-card)'
                                        }}
                                    >
                                        <div className="flex items-center gap-2.5">
                                            <div
                                                className="h-8 w-8 rounded-xl flex items-center justify-center flex-shrink-0"
                                                style={{ backgroundColor: 'rgba(184,93,0,0.15)', color: 'var(--accent-orange)' }}
                                            >
                                                <Layers className="h-4 w-4" />
                                            </div>
                                            <div className="relative w-full">
                                                <p className="text-[9px] font-bold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
                                                    Lote Analizado
                                                </p>
                                                <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                                                    {activeLote ? `Lote: ${activeLote.LOTE}` : (formula.LOTE ? `Lote: ${formula.LOTE}` : 'Datos Base de Fórmula')}
                                                </p>
                                                <button
                                                    onClick={handleQualityControlCurrentLote}
                                                    className="bg-[#CC5200] absolute top-0 right-0 hover:bg-[#b84a00] text-white px-3 py-2 rounded-xl font-bold text-xs tracking-wider transition-colors shadow-sm flex items-center justify-center gap-1.5 flex-shrink-0"
                                                    title="Abrir Control de Calidad para este lote"
                                                >
                                                    QC
                                                </button>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                                            {effectiveLotes.length > 0 ? (
                                                <div className="flex items-center gap-2 w-full sm:w-auto">
                                                    <select
                                                        value={selectedLoteIndex}
                                                        onChange={(e) => setSelectedLoteIndex(Number(e.target.value))}
                                                        className="w-full sm:w-auto px-3 py-2 rounded-xl text-xs font-bold border focus:outline-none transition-colors cursor-pointer"
                                                        style={{
                                                            backgroundColor: 'var(--bg-app)',
                                                            borderColor: 'var(--border-ingredient-card)',
                                                            color: 'var(--text-primary)'
                                                        }}
                                                    >
                                                        {effectiveLotes.map((lote: any, idx: number) => (
                                                            <option key={idx} value={idx}>
                                                                {lote.LOTE} {lote.FECHA ? `(${formatDate(lote.FECHA)})` : ''} {idx === 0 ? '★ Último' : ''}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                            ) : (
                                                <span className="text-[10px] font-medium italic" style={{ color: 'var(--text-muted)' }}>
                                                    Sin historial de lotes registrado
                                                </span>
                                            )}


                                        </div>
                                    </div>

                                    {/* Fecha del lote seleccionado (si existe) */}
                                    {activeLote?.FECHA && (
                                        <div className="flex items-center gap-2 px-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                                            <Calendar className="h-3.5 w-3.5" style={{ color: 'var(--accent-orange)' }} />
                                            <span>Fecha de medición del lote: <strong style={{ color: 'var(--text-secondary)' }}>{formatDate(activeLote.FECHA)}</strong></span>
                                        </div>
                                    )}

                                    {/* LAB Comparison table */}
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between px-1 mb-3">
                                            <h4
                                                className="text-[10px] font-bold uppercase tracking-[0.2em]"
                                                style={{ color: 'var(--text-muted)' }}
                                            >
                                                Comparativa CIELAB
                                            </h4>
                                            <Activity className="h-3.5 w-3.5" style={{ color: 'var(--accent-orange)' }} />
                                        </div>

                                        <div
                                            className="rounded-2xl overflow-hidden"
                                            style={{
                                                backgroundColor: 'var(--bg-ingredient-card)',
                                                border: '1px solid var(--border-ingredient-card)'
                                            }}
                                        >
                                            {/* Table header */}
                                            <div
                                                className="grid grid-cols-4"
                                                style={{ backgroundColor: 'var(--bg-table-header)', borderBottom: '1px solid var(--border-ingredient-card)' }}
                                            >
                                                {[
                                                    { label: '', color: 'var(--text-muted)' },
                                                    { label: 'L*', color: 'var(--text-primary)' },
                                                    { label: 'a*', color: '#34d399' },
                                                    { label: 'b*', color: '#fbbf24' },
                                                ].map((h, i) => (
                                                    <div
                                                        key={i}
                                                        className="p-3 text-center"
                                                        style={{ borderRight: i < 3 ? '1px solid var(--border-ingredient-card)' : 'none' }}
                                                    >
                                                        <span
                                                            className="text-[10px] font-bold uppercase tracking-widest"
                                                            style={{ color: h.color }}
                                                        >
                                                            {h.label}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>

                                            {/* Rows */}
                                            {[
                                                {
                                                    label: 'Patrón',
                                                    labelColor: 'var(--accent-orange)',
                                                    l: effectivePatternL,
                                                    a: effectivePatternA,
                                                    b: effectivePatternB,
                                                },
                                                {
                                                    label: 'Muestra',
                                                    labelColor: 'var(--accent-color)',
                                                    l: effectiveSampleL,
                                                    a: effectiveSampleA,
                                                    b: effectiveSampleB,
                                                },
                                            ].map((row, idx) => (
                                                <div
                                                    key={row.label}
                                                    className="grid grid-cols-4"
                                                    style={{ borderBottom: idx < 1 ? '1px solid var(--border-ingredient-card)' : 'none' }}
                                                >
                                                    <div
                                                        className="p-4 text-center"
                                                        style={{
                                                            borderRight: '1px solid var(--border-ingredient-card)',
                                                            backgroundColor: 'var(--bg-table-row-alt)'
                                                        }}
                                                    >
                                                        <span
                                                            className="text-[10px] font-bold uppercase tracking-widest"
                                                            style={{ color: row.labelColor }}
                                                        >
                                                            {row.label}
                                                        </span>
                                                    </div>
                                                    {[
                                                        { val: row.l, color: 'var(--text-primary)', alt: false },
                                                        { val: row.a, color: '#34d399', alt: true },
                                                        { val: row.b, color: '#fbbf24', alt: false },
                                                    ].map((cell, cIdx) => (
                                                        <div
                                                            key={cIdx}
                                                            className="p-4 text-center"
                                                            style={{
                                                                borderRight: cIdx < 2 ? '1px solid var(--border-ingredient-card)' : 'none',
                                                                backgroundColor: cell.alt ? 'var(--bg-table-row-alt)' : undefined
                                                            }}
                                                        >
                                                            <span className="text-sm font-mono font-bold" style={{ color: cell.color }}>
                                                                {Number(cell.val || 0).toFixed(2)}
                                                            </span>
                                                        </div>
                                                    ))}
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Deltas */}
                                    <div className="space-y-3">
                                        <h4
                                            className="text-[10px] font-bold uppercase tracking-[0.2em] px-1"
                                            style={{ color: 'var(--text-muted)' }}
                                        >
                                            Diferenciales (Δ)
                                        </h4>
                                        <div className="grid grid-cols-3 gap-2">
                                            {[
                                                { key: 'DELTAL', label: 'ΔL', val: diffL },
                                                { key: 'DELTAA', label: 'Δa', val: diffA },
                                                { key: 'DELTAB', label: 'Δb', val: diffB }
                                            ].map(({ key, label, val }) => {
                                                const positive = val >= 0;
                                                return (
                                                    <div
                                                        key={key}
                                                        className="p-4 rounded-xl text-center"
                                                        style={{
                                                            backgroundColor: 'var(--bg-ingredient-card)',
                                                            border: '1px solid var(--border-ingredient-card)'
                                                        }}
                                                    >
                                                        <p
                                                            className="text-[9px] font-bold uppercase tracking-widest mb-2"
                                                            style={{ color: 'var(--text-muted)' }}
                                                        >
                                                            {label}
                                                        </p>
                                                        <p
                                                            className="font-mono text-lg font-black"
                                                            style={{ color: positive ? '#34d399' : '#f87171' }}
                                                        >
                                                            {val.toFixed(2)}
                                                        </p>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* ΔE Total — hero card */}
                                        <div
                                            className="relative overflow-hidden p-6 rounded-2xl flex flex-col items-center justify-center gap-3"
                                            style={{
                                                background: 'var(--bg-delta-hero)',
                                                border: '1px solid rgba(184,93,0,0.3)',
                                                boxShadow: '0 8px 32px rgba(184,93,0,0.08)'
                                            }}
                                        >
                                            {/* Radial glow */}
                                            <div
                                                className="absolute inset-0"
                                                style={{
                                                    background: 'radial-gradient(circle at 30% 20%, rgba(184,93,0,0.1), transparent 70%)',
                                                    pointerEvents: 'none'
                                                }}
                                            />
                                            {/* Accent top bar */}
                                            <div
                                                className="absolute top-0 left-0 right-0 h-0.5"
                                                style={{ background: 'linear-gradient(to right, var(--accent-orange), transparent)' }}
                                            />

                                            <div className="relative z-10 w-full flex items-center justify-between gap-4">
                                                <span
                                                    className="text-xs font-bold uppercase tracking-[0.2em]"
                                                    style={{ color: 'var(--accent-orange)' }}
                                                >
                                                    Delta E
                                                </span>
                                                <span
                                                    className="font-mono text-3xl sm:text-4xl font-black tracking-tighter drop-shadow-lg"
                                                    style={{ color: 'var(--text-primary)' }}
                                                >
                                                    {currentDelta.toFixed(2)}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* ══ TAB: PROCESOS ══ */}
                            {activeTab === 'procesos' && (
                                <div className="p-4 sm:p-6 space-y-4">
                                    {processes.length > 0 ? (
                                        <div className="relative">
                                            {/* Timeline line */}
                                            <div
                                                className="absolute left-5 top-3 bottom-3 w-0.5"
                                                style={{ backgroundColor: 'rgba(184,93,0,0.2)' }}
                                            />
                                            <div className="space-y-4">
                                                {processes.map((proc, idx) => (
                                                    <motion.div
                                                        key={idx}
                                                        initial={{ opacity: 0, x: -12 }}
                                                        animate={{ opacity: 1, x: 0 }}
                                                        transition={{ delay: idx * 0.08 }}
                                                        className="relative flex items-start gap-4 pl-10"
                                                    >
                                                        {/* Timeline dot */}
                                                        <div
                                                            className="absolute left-3 top-1.5 h-4 w-4 -translate-x-1/2 rounded-full z-10 flex items-center justify-center"
                                                            style={{
                                                                border: '2px solid var(--accent-orange)',
                                                                backgroundColor: 'var(--bg-app)'
                                                            }}
                                                        >
                                                            <div
                                                                className="h-1.5 w-1.5 rounded-full"
                                                                style={{ backgroundColor: 'var(--accent-orange)' }}
                                                            />
                                                        </div>

                                                        {/* Process card */}
                                                        <div
                                                            className="w-full p-4 rounded-xl transition-all duration-200"
                                                            style={{
                                                                backgroundColor: 'var(--bg-ingredient-card)',
                                                                border: '1px solid var(--border-ingredient-card)'
                                                            }}
                                                        >
                                                            <div className="flex items-center gap-2 mb-2">
                                                                <span
                                                                    className="h-5 w-5 rounded-lg text-[9px] font-black flex items-center justify-center"
                                                                    style={{
                                                                        backgroundColor: 'rgba(184,93,0,0.2)',
                                                                        color: 'var(--accent-orange)'
                                                                    }}
                                                                >
                                                                    {proc.id}
                                                                </span>
                                                                <span
                                                                    className="text-[10px] font-bold uppercase tracking-widest"
                                                                    style={{ color: 'var(--text-muted)' }}
                                                                >
                                                                    Paso del Proceso
                                                                </span>
                                                            </div>
                                                            <p
                                                                className="text-sm leading-relaxed font-medium"
                                                                style={{ color: 'var(--text-secondary)', whiteSpace: 'pre-line' }}
                                                            >
                                                                {proc.text}
                                                            </p>
                                                        </div>
                                                    </motion.div>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="py-20 text-center">
                                            <ClipboardList
                                                className="h-10 w-10 mx-auto mb-3 opacity-20"
                                                style={{ color: 'var(--text-muted)' }}
                                            />
                                            <p
                                                className="text-sm font-medium italic"
                                                style={{ color: 'var(--text-muted)' }}
                                            >
                                                No hay procesos definidos.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* ══ TAB: NOTAS ══ */}
                            {activeTab === 'obs' && isSuper && (
                                <div className="p-4 sm:p-6">
                                    {formula.OBSERVACIONES ? (
                                        <div
                                            className="p-5 rounded-2xl"
                                            style={{
                                                backgroundColor: 'var(--bg-ingredient-card)',
                                                border: '1px solid var(--border-ingredient-card)'
                                            }}
                                        >
                                            <div className="flex items-center gap-2 mb-4">
                                                <MessageSquare
                                                    className="h-4 w-4"
                                                    style={{ color: 'var(--accent-orange)', opacity: 0.7 }}
                                                />
                                                <span
                                                    className="text-[10px] font-bold uppercase tracking-widest"
                                                    style={{ color: 'var(--text-muted)' }}
                                                >
                                                    Observaciones
                                                </span>
                                            </div>
                                            <p
                                                className="text-sm leading-relaxed whitespace-pre-line font-medium italic"
                                                style={{ color: 'var(--text-secondary)', whiteSpace: 'pre-line' }}
                                            >
                                                "{formula.OBSERVACIONES}"
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="py-20 text-center">
                                            <MessageSquare
                                                className="h-10 w-10 mx-auto mb-3 opacity-20"
                                                style={{ color: 'var(--text-muted)' }}
                                            />
                                            <p
                                                className="text-sm font-medium italic"
                                                style={{ color: 'var(--text-muted)' }}
                                            >
                                                No hay observaciones.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* ══ TAB: FICHA TÉCNICA ══ */}
                            {activeTab === 'fichatecnica' && (
                                <div ref={pdfContainerRef} className="flex flex-col items-center p-4" style={{ minHeight: '100%', overflowY: 'auto' }}>
                                    <PdfTabContent
                                        field="FICHATECNICA"
                                        hasPdf={basePdfData.FICHATECNICA}
                                        label="Ficha Técnica"
                                        pdfBlobUrls={pdfBlobUrls}
                                        pdfLoading={pdfLoading}
                                        pdfNumPages={pdfNumPages}
                                        pdfContainerWidth={pdfContainerWidth}
                                        containerRef={pdfContainerRef}
                                        onContainerResize={setPdfContainerWidth}
                                        onPageCount={(f, c) => setPdfNumPages(p => ({ ...p, [f]: c }))}
                                        onLoadError={(f) => setPdfBlobUrls(p => ({ ...p, [f]: null }))}
                                    />
                                </div>
                            )}

                            {/* ══ TAB: FICHA SEGURIDAD ══ */}
                            {activeTab === 'fichaseguridad' && (
                                <div ref={pdfContainerRef} className="flex flex-col items-center p-4" style={{ minHeight: '100%', overflowY: 'auto' }}>
                                    <PdfTabContent
                                        field="FICHASEGURIDAD"
                                        hasPdf={basePdfData.FICHASEGURIDAD}
                                        label="Ficha de Seguridad"
                                        pdfBlobUrls={pdfBlobUrls}
                                        pdfLoading={pdfLoading}
                                        pdfNumPages={pdfNumPages}
                                        pdfContainerWidth={pdfContainerWidth}
                                        containerRef={pdfContainerRef}
                                        onContainerResize={setPdfContainerWidth}
                                        onPageCount={(f, c) => setPdfNumPages(p => ({ ...p, [f]: c }))}
                                        onLoadError={(f) => setPdfBlobUrls(p => ({ ...p, [f]: null }))}
                                    />
                                </div>
                            )}
                        </div>

                        {/* ── Footer CTA ── */}
                        <div
                            className="flex-shrink-0 p-4 sm:p-5"
                            style={{
                                backgroundColor: 'var(--bg-tabs-nav)',
                                borderTop: '1px solid var(--border-card)'
                            }}
                        >
                            <button
                                onClick={onClose}
                                className="w-full py-4 rounded-2xl font-black uppercase tracking-widest text-xs text-white transition-all duration-200 active:scale-[0.98] relative overflow-hidden group"
                                style={{
                                    background: 'linear-gradient(135deg, #CC5200 0%, var(--accent-orange) 50%, #CC5200 100%)',
                                    backgroundSize: '200% 100%',
                                    boxShadow: '0 4px 20px rgba(184,93,0,0.3), 0 1px 0 rgba(255,255,255,0.08) inset'
                                }}
                                onMouseEnter={e => {
                                    (e.currentTarget as HTMLButtonElement).style.backgroundPosition = '100% 0';
                                    (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 6px 28px rgba(204,82,0,0.45), 0 1px 0 rgba(255,255,255,0.1) inset';
                                }}
                                onMouseLeave={e => {
                                    (e.currentTarget as HTMLButtonElement).style.backgroundPosition = '0% 0';
                                    (e.currentTarget as HTMLButtonElement).style.boxShadow = '0 4px 20px rgba(184,93,0,0.3), 0 1px 0 rgba(255,255,255,0.08) inset';
                                }}
                            >
                                <span className="relative z-10">Cerrar Detalle</span>
                            </button>
                        </div>
                    </motion.div>

                    {/* Modal selector de Lotes */}
                    {isLoteModalOpen && lotesPersonales && lotesPersonales.length > 0 && (
                        <div
                            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
                            onClick={() => setIsLoteModalOpen(false)}
                        >
                            <motion.div
                                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                                transition={{ duration: 0.15 }}
                                onClick={(e) => e.stopPropagation()}
                                className="w-full max-w-md rounded-2xl overflow-hidden shadow-2xl"
                                style={{
                                    backgroundColor: 'var(--bg-modal, #141414)',
                                    border: '1px solid var(--border-ingredient-card)'
                                }}
                            >
                                <div
                                    className="flex items-center justify-between px-5 py-3.5 border-b"
                                    style={{
                                        borderColor: '#A34100',
                                        backgroundColor: '#CC5200'
                                    }}
                                >
                                    <h4
                                        className="text-xs font-black uppercase tracking-widest text-white"
                                    >
                                        LOTES
                                    </h4>
                                    <button
                                        type="button"
                                        onClick={() => setIsLoteModalOpen(false)}
                                        className="p-1 rounded-lg transition-colors hover:bg-white/15 text-white"
                                    >
                                        <X size={16} />
                                    </button>
                                </div>

                                <div className="max-h-80 overflow-y-auto divide-y divide-gray-200 bg-white">
                                    {lotesPersonales.map((item: any, idx: number) => {
                                        const isSelected = idx === selectedLoteIndex;
                                        return (
                                            <button
                                                key={idx}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedLoteIndex(idx);
                                                    setIsLoteModalOpen(false);
                                                }}
                                                className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:brightness-95 cursor-pointer"
                                                style={{
                                                    backgroundColor: isSelected
                                                        ? '#FED7AA'
                                                        : idx % 2 === 0
                                                            ? '#FFF3E6'
                                                            : '#F3F4F6'
                                                }}
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-2">
                                                        <span
                                                            className="text-xs font-bold truncate"
                                                            style={{ color: isSelected ? '#CC5200' : '#1F2937' }}
                                                        >
                                                            {item.LOTE}
                                                        </span>
                                                        <span
                                                            className="text-[10px] font-bold font-mono"
                                                            style={{ color: parseFloat(item.DELTA || '0') < 1 ? '#059669' : '#DC2626' }}
                                                        >
                                                            ΔE {parseFloat(item.DELTA || '0').toFixed(2)}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-3 mt-1 text-[10px] font-mono text-gray-600">
                                                        <span>{formatDate(item.FECHA)}</span>
                                                        <span>L* {parseFloat(item.LO || '0').toFixed(2)}</span>
                                                        <span>a* {parseFloat(item.AO || '0').toFixed(2)}</span>
                                                        <span>b* {parseFloat(item.BO || '0').toFixed(2)}</span>
                                                    </div>
                                                </div>
                                                {isSelected && (
                                                    <Check size={16} className="flex-shrink-0" style={{ color: '#CC5200' }} />
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </motion.div>
                        </div>
                    )}
                </>
            )}
        </AnimatePresence>
    );
}
