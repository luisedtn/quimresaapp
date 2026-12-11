import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, Search, Scan, Keyboard, Layers, ChevronRight, Target, Sliders, Beaker, Check, Sparkles, Droplets, Activity, ClipboardList, MessageSquare, FileText, AlertTriangle } from 'lucide-react';
import { useNixDevice } from '../hooks/useNixDevice';
import EscaneoQC from '../components/EscaneoQC';
import { deltaE2000 } from '../services/NixBluetoothService';
import { API_BASE_URL } from '../config';
import { PdfTabContent } from '../components/DetalleFormula';

// ----------------------------------------------------------------
// L*a*b* → sRGB hex helper (identical to QualityControl)
// ----------------------------------------------------------------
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
    const gamma = (c: number) =>
        Math.round(Math.max(0, Math.min(255, (c > 0.0031308 ? 1.055 * Math.pow(c, 1 / 2.4) - 0.055 : 12.92 * c) * 255)));
    return `#${gamma(rl).toString(16).padStart(2, '0')}${gamma(gl).toString(16).padStart(2, '0')}${gamma(bl).toString(16).padStart(2, '0')}`;
}

function isLightColor(hex: string | null): boolean {
    if (!hex || hex === '#111' || hex === '#------') return false;
    const c = hex.replace('#', '');
    if (c.length < 6) return false;
    const r = parseInt(c.substring(0, 2), 16);
    const g = parseInt(c.substring(2, 4), 16);
    const b = parseInt(c.substring(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 140;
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

// ----------------------------------------------------------------
// Interfaces
// ----------------------------------------------------------------
interface MatchResult {
    formula: any;
    deltaE: number;
    source: 'standard' | 'personal';
    hex: string;
}

interface ComponentColor {
    code: string;
    rgb: string;       // hex color
    isBase: boolean;
    baseType?: 'white' | 'transparent' | 'colored' | 'colorant';
    quantity?: number; // Cantidad en la fórmula
    calculatedQuantity?: number; // Cantidad calculada para el volumen actual
    ml?: number;
    rho?: number;
}

// ----------------------------------------------------------------
// Component
// ----------------------------------------------------------------
export default function ColorMatch() {
    const navigate = useNavigate();
    const location = useLocation();
    const { isConnected, measure, isMeasuring } = useNixDevice();
    const [showEscaneoModal, setShowEscaneoModal] = useState(false);

    // Helper function to normalize decimal separator (comma to dot)
    const normalizeDecimal = (value: string | number | undefined): number => {
        if (typeof value === 'number') return value;
        if (value === undefined || value === null) return 0;
        return parseFloat(value.toString().replace(',', '.')) || 0;
    };

    // Patron (target) color
    const [patronL, setPatronL] = useState('');
    const [patronA, setPatronA] = useState('');
    const [patronB, setPatronB] = useState('');
    const [patronRed, setPatronRed] = useState('');
    const [patronGreen, setPatronGreen] = useState('');
    const [patronBlue, setPatronBlue] = useState('');
    const [patronHex, setPatronHex] = useState<string | null>(null);
    const labRef = useRef({ l: '', a: '', b: '' });
    const rgbRef = useRef({ r: '', g: '', b: '' });
    const isRestoringRef = useRef(false);

    // Toggle manual input
    const [inputMode, setInputMode] = useState<'device' | 'manual'>('manual');
    const [formulaNameSearch, setFormulaNameSearch] = useState('');
    const [clientSearchText, setClientSearchText] = useState('');
    const [selectedClient, setSelectedClient] = useState<{ CODIGO: number; NOMBRE: string } | null>(null);
    const [clientSuggestions, setClientSuggestions] = useState<{ CODIGO: number; NOMBRE: string }[]>([]);
    const [showClientDropdown, setShowClientDropdown] = useState(false);
    const [isSearchingClients, setIsSearchingClients] = useState(false);
    const clientInputRef = useRef<HTMLInputElement>(null);
    const lInputRef = useRef<HTMLInputElement>(null);

    // Save Formula Modal state
    const [showSaveModal, setShowSaveModal] = useState(false);
    const [saveFormulaName, setSaveFormulaName] = useState('');
    const [saveFormulaClientId, setSaveFormulaClientId] = useState<string>('');
    const [saveFormulaLote, setSaveFormulaLote] = useState('');
    const [saveClientsList, setSaveClientsList] = useState<{ CODIGO: number; NOMBRE: string }[]>([]);
    const [saveClientSearchText, setSaveClientSearchText] = useState('');
    const [saveClientSuggestions, setSaveClientSuggestions] = useState<{ CODIGO: number; NOMBRE: string }[]>([]);
    const [showSaveClientDropdown, setShowSaveClientDropdown] = useState(false);
    const [isSavingFormula, setIsSavingFormula] = useState(false);
    const [saveModalError, setSaveModalError] = useState<string | null>(null);
    const [showSaveSuccessModal, setShowSaveSuccessModal] = useState(false);
    const [hasSavedNewFormula, setHasSavedNewFormula] = useState(false);

    useEffect(() => {
        if (!showSaveModal) return;
        const query = saveClientSearchText.trim();
        const selectedObj = saveClientsList.find((c) => String(c.CODIGO) === saveFormulaClientId);
        if (query.length < 3 || (selectedObj && (selectedObj.NOMBRE || '').trim() === query)) {
            setSaveClientSuggestions([]);
            if (query.length < 3) setShowSaveClientDropdown(false);
            return;
        }

        const timer = setTimeout(() => {
            const qLower = query.toLowerCase();
            const filtered = saveClientsList.filter((c) =>
                (c.NOMBRE || '').toLowerCase().includes(qLower)
            );
            setSaveClientSuggestions(filtered);
            setShowSaveClientDropdown(true);
        }, 450);

        return () => clearTimeout(timer);
    }, [saveClientSearchText, saveFormulaClientId, saveClientsList, showSaveModal]);

    useEffect(() => {
        const query = clientSearchText.trim();
        if (query.length < 3 || (selectedClient && (selectedClient.NOMBRE || '').trim() === query)) {
            setClientSuggestions([]);
            if (query.length < 3) setShowClientDropdown(false);
            return;
        }

        const timer = setTimeout(async () => {
            console.log(`[CLIENT-SEARCH] Iniciando búsqueda de clientes con texto="${query}" (campo: NOMBRE)`);
            setIsSearchingClients(true);
            setShowClientDropdown(true);
            try {
                const token = localStorage.getItem('token');
                if (!token) {
                    console.warn('[CLIENT-SEARCH] Sin token de autenticación');
                    return;
                }
                const url = `${API_BASE_URL}/api/clientes?q=${encodeURIComponent(query)}`;
                console.log(`[CLIENT-SEARCH] Consultando: ${url}`);
                const res = await fetch(url, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                console.log(`[CLIENT-SEARCH] Respuesta HTTP: ${res.status}`);
                if (res.ok) {
                    const data = await res.json();
                    console.log(`[CLIENT-SEARCH] Clientes encontrados: ${data.length}`, data.map((c: any) => ({ CODIGO: c.CODIGO, NOMBRE: c.NOMBRE })));
                    setClientSuggestions(data);
                    setShowClientDropdown(true);
                }
            } catch (err) {
                console.error('[CLIENT-SEARCH] Error buscando clientes:', err);
            } finally {
                setIsSearchingClients(false);
            }
        }, 450);

        return () => clearTimeout(timer);
    }, [clientSearchText, selectedClient]);

    // Search & results
    const [searchResults, setSearchResults] = useState<MatchResult[]>([]);
    const [maxResults, setMaxResults] = useState(5);
    const [isSearching, setIsSearching] = useState(false);
    const [hasSearched, setHasSearched] = useState(false);

    // Selected formula details
    const [selectedMatch, setSelectedMatch] = useState<MatchResult | null>(null);
    const [componentColors, setComponentColors] = useState<ComponentColor[]>([]);
    const [loadingComponents, setLoadingComponents] = useState(false);
    const [prepareAmount, setPrepareAmount] = useState<string | number>(1.0);
    const [showReadingModal, setShowReadingModal] = useState(false);
    const [sampleL, setSampleL] = useState<string | null>(null);
    const [sampleA, setSampleA] = useState<string | null>(null);
    const [sampleB, setSampleB] = useState<string | null>(null);
    const [sampleDe, setSampleDe] = useState<number | null>(null);

    const [currentLote, setCurrentLote] = useState<string>('');

    useEffect(() => {
        console.log('[ColorMatch][currentLote] Estado actualizado:', currentLote);
    }, [currentLote]);
    const [technicalLog, setTechnicalLog] = useState<{
        timestamp: string;
        type: 'INICIO' | 'ADICION' | 'MEDICION';
        description: string;
        data?: any;
    }[]>([]);

    const [showHistoryModal, setShowHistoryModal] = useState(false);
    const [historyItems, setHistoryItems] = useState<any[]>([]);

    // isSuper: read once from localStorage — true if client has issuper flag
    const isSuper: boolean = (() => {
        try {
            const ud = localStorage.getItem('userData');
            if (!ud) return false;
            const parsed = JSON.parse(ud);
            console.log('[ColorMatch] userData:', parsed, '| issuper:', parsed?.issuper);
            return parsed?.issuper === true;
        } catch { return false; }
    })();

    // Formula detail tabs & PDF state
    const [formulaTab, setFormulaTab] = useState<'mezcla' | 'lab' | 'procesos' | 'obs' | 'fichatecnica' | 'fichaseguridad'>('mezcla');
    const [basePdfData, setBasePdfData] = useState<{ FICHATECNICA: boolean; FICHASEGURIDAD: boolean; ID: number | null }>({
        FICHATECNICA: false,
        FICHASEGURIDAD: false,
        ID: null,
    });
    const [pdfBlobUrls, setPdfBlobUrls] = useState<Record<string, string | null>>({});
    const [pdfLoading, setPdfLoading] = useState<Record<string, boolean>>({});
    const [pdfNumPages, setPdfNumPages] = useState<Record<string, number>>({});
    const [pdfContainerWidth, setPdfContainerWidth] = useState<number>(380);
    const pdfContainerRef = useRef<HTMLDivElement | null>(null);

    // Reset tab and fetch base PDF metadata when selectedMatch changes
    useEffect(() => {
        setFormulaTab('mezcla');
        setBasePdfData({ FICHATECNICA: false, FICHASEGURIDAD: false, ID: null });
        setPdfBlobUrls({});
        setPdfLoading({});
        setPdfNumPages({});

        const f = selectedMatch?.formula;
        if (!f) return;
        const baseCode = f.RESERVA || f.CBASE || f.IDPRODUCTO?.toString();
        if (!baseCode) return;

        const token = localStorage.getItem('token');
        const userDataStr = localStorage.getItem('userData');
        const userData = userDataStr ? JSON.parse(userDataStr) : null;
        const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (userData?.idcliente) headers['x-client-id'] = userData.idcliente.toString();

        fetch(`${API_BASE_URL}/api/bases?exactCode=${encodeURIComponent(baseCode)}&limit=1`, { headers })
            .then(r => r.ok ? r.json() : null)
            .then(data => {
                const record = data?.records?.[0];
                if (record) {
                    setBasePdfData({
                        FICHATECNICA: record.FICHATECNICA === true || !!record.FICHATECNICA,
                        FICHASEGURIDAD: record.FICHASEGURIDAD === true || !!record.FICHASEGURIDAD,
                        ID: record.ID,
                    });
                }
            })
            .catch(() => {
                setBasePdfData({ FICHATECNICA: false, FICHASEGURIDAD: false, ID: null });
            });
    }, [selectedMatch]);

    // Fetch PDF blob when activating fichatecnica or fichaseguridad tab
    useEffect(() => {
        if (!selectedMatch) return;
        const field = formulaTab === 'fichatecnica' ? 'FICHATECNICA'
            : formulaTab === 'fichaseguridad' ? 'FICHASEGURIDAD'
                : null;
        if (!field || !basePdfData.ID) return;
        const hasPdf = field === 'FICHATECNICA' ? basePdfData.FICHATECNICA : basePdfData.FICHASEGURIDAD;
        if (!hasPdf || pdfBlobUrls[field] !== undefined || pdfLoading[field]) return;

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
                setPdfBlobUrls(prev => ({ ...prev, [field]: URL.createObjectURL(blob) }));
            })
            .catch(() => {
                setPdfBlobUrls(prev => ({ ...prev, [field]: null }));
            })
            .finally(() => {
                setPdfLoading(prev => ({ ...prev, [field]: false }));
            });
    }, [selectedMatch, formulaTab, basePdfData.ID, basePdfData.FICHATECNICA, basePdfData.FICHASEGURIDAD]);

    const logTechnicalStep = useCallback(async (tipoPaso: string, datos: any, description?: string, explicitLote?: string) => {
        const loteToUse = explicitLote || currentLote;
        console.log('[ColorMatch][currentLote] logTechnicalStep:', { tipoPaso, explicitLote, currentLote, loteToUse });
        if (!selectedMatch || !loteToUse) return;
        const f = selectedMatch.formula;
        try {
            const token = localStorage.getItem('token');
            if (!token) {
                localStorage.removeItem('userData');
                navigate('/login');
                return;
            }

            const userDataStr = localStorage.getItem('userData');
            const userDataObj = userDataStr ? JSON.parse(userDataStr) : null;
            const headers: any = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            };
            if (userDataObj?.idcliente) {
                headers['x-client-id'] = userDataObj.idcliente.toString();
            }

            await fetch(`${API_BASE_URL}/api/ajustes/registrar-paso`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    formulaCode: f.CODIGO || '',
                    formulaName: f.NOMBREFORMULA || f.NOMBRE || 'Sin nombre',
                    lote: loteToUse,
                    tipoPaso,
                    descripcion: description || (tipoPaso === 'ADICION' ? 'Adición aplicada' : (tipoPaso === 'MEDICION' ? 'Medición realizada' : 'Paso registrado')),
                    datos
                })
            });

            // Update local state
            setTechnicalLog(prev => [...prev, {
                timestamp: new Date().toISOString(),
                type: tipoPaso as any,
                description: description || (tipoPaso === 'ADICION' ? 'Adición aplicada' : 'Medición realizada'),
                data: datos
            }]);
        } catch (e) {
            console.error("Error logging technical step", e);
        }
    }, [currentLote, selectedMatch]);

    const generateLote = () => {
        const now = new Date();
        const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
        const random = Math.floor(1000 + Math.random() * 9000);
        return `BATCH-${dateStr}-${random}`;
    };

    // Escuchar sugerencias de la IA
    useEffect(() => {
        const handleSuggestions = (e: any) => {
            const { suggestions } = e.detail;
            if (!suggestions || suggestions.length === 0) return;

            setComponentColors(prev => {
                const updated = [...prev].map(c => ({ ...c })); // deep copy
                suggestions.forEach((s: any) => {
                    const existing = updated.find(c => c.code === s.code);
                    if (existing) {
                        existing.calculatedQuantity = (existing.calculatedQuantity || 0) + s.quantity;
                    } else {
                        updated.push({
                            code: s.code,
                            rgb: s.color,
                            isBase: false,
                            baseType: 'colorant',
                            quantity: 0,
                            calculatedQuantity: s.quantity
                        });
                    }
                });
                return updated;
            });

            // Registrar adición en el historial con contexto de color
            logTechnicalStep('ADICION',
                {
                    suggestions,
                    currentLAB: {
                        l: parseFloat(sampleL || patronL),
                        a: parseFloat(sampleA || patronA),
                        b: parseFloat(sampleB || patronB)
                    },
                    currentDeltaE: sampleDe || selectedMatch?.deltaE
                },
                `Ajuste técnico: ${suggestions.map((s: any) => `${s.code} (+${s.quantity}g)`).join(', ')}`
            );

            // Abrir modal de nueva lectura
            setShowReadingModal(true);
        };

        window.addEventListener('apply-ai-suggestions', handleSuggestions);
        return () => window.removeEventListener('apply-ai-suggestions', handleSuggestions);
    }, [selectedMatch, currentLote, sampleL, sampleA, sampleB, sampleDe, patronL, patronA, patronB, logTechnicalStep]);

    // Sincronizar contexto para el Asistente IA
    useEffect(() => {
        if (selectedMatch) {
            const context = {
                standard: {
                    l: parseFloat(patronL) || 0,
                    a: parseFloat(patronA) || 0,
                    b: parseFloat(patronB) || 0,
                    hex: patronHex
                },
                sample: {
                    l: parseFloat(selectedMatch.formula.L || '0'),
                    a: parseFloat(selectedMatch.formula.A || '0'),
                    b: parseFloat(selectedMatch.formula.B || '0'),
                    name: selectedMatch.formula.NOMBREFORMULA || selectedMatch.formula.NOMBRE,
                    hex: selectedMatch.hex
                },
                de: selectedMatch.deltaE,
                dL: parseFloat(selectedMatch.formula.L || '0') - (parseFloat(patronL) || 0),
                dA: parseFloat(selectedMatch.formula.A || '0') - (parseFloat(patronA) || 0),
                dB: parseFloat(selectedMatch.formula.B || '0') - (parseFloat(patronB) || 0),
                prepareAmount: normalizeDecimal(prepareAmount),
                componentColors: componentColors,
                lote: currentLote
            };
            localStorage.setItem('qc_context', JSON.stringify(context));
            window.dispatchEvent(new CustomEvent('qc-context-updated'));
        }
    }, [selectedMatch, patronL, patronA, patronB, componentColors, prepareAmount, currentLote]);


    // Recompute hex preview and clear previous search when input changes
    useEffect(() => {
        const l = parseFloat(patronL);
        const a = parseFloat(patronA);
        const b = parseFloat(patronB);
        if (!isNaN(l) && !isNaN(a) && !isNaN(b)) {
            setPatronHex(labToHex(l, a, b));
        } else {
            setPatronHex(null);
        }

        // Si el usuario cambia los parámetros, limpiamos los resultados anteriores
        if (hasSearched && !isRestoringRef.current) {
            setSearchResults([]);
            setHasSearched(false);
            setSelectedMatch(null);
            setComponentColors([]);
        }
        isRestoringRef.current = false;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [patronL, patronA, patronB]);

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

    // ----------------------------------------------------------------
    // Capture from device
    // ----------------------------------------------------------------
    const handleDeviceCapture = () => {
        setShowEscaneoModal(true);
    };

    const handleEscaneoConfirm = (result: { l: number; a: number; b: number; hex: string; name: string }) => {
        setShowEscaneoModal(false);
        const rl = result.l;
        const ra = result.a;
        const rb = result.b;
        isRestoringRef.current = true;
        setPatronL(rl.toFixed(2));
        setPatronA(ra.toFixed(2));
        setPatronB(rb.toFixed(2));
        labRef.current = { l: rl.toFixed(2), a: ra.toFixed(2), b: rb.toFixed(2) };
        setPatronHex(result.hex || labToHex(rl, ra, rb));

        // Registrar lectura de patrón si hay un lote activo
        if (currentLote && selectedMatch) {
            logTechnicalStep('LECTURA_PATRON', { l: rl, a: ra, b: rb }, 'Lectura de patrón con dispositivo');
        }

        // Ejecutar búsqueda automáticamente tras obtener la lectura
        handleSearch(undefined, {
            l: parseFloat(rl.toFixed(2)),
            a: parseFloat(ra.toFixed(2)),
            b: parseFloat(rb.toFixed(2)),
        });
    };

    useEffect(() => {
        if (isConnected && (location.state?.autoRead || location.state?.escaneoMode)) {
            // Limpiar autoRead / escaneoMode del state para que no se vuelva a ejecutar en un re-render
            navigate('.', { replace: true, state: { ...location.state, autoRead: undefined, escaneoMode: undefined } });
            // Seleccionar modo dispositivo automáticamente
            setInputMode('device');
            // Reabrir la ventana de toma de lecturas
            setTimeout(() => setShowEscaneoModal(true), 200);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isConnected, location.state, navigate]);

    // Restore search state but always start on the initial interface
    useEffect(() => {
        try {
            const saved = localStorage.getItem('color_match_restore');
            if (saved) {
                isRestoringRef.current = true;
                const s = JSON.parse(saved);
                const formatLabVal = (v: string) => {
                    const n = parseFloat(v);
                    return v !== '' && !isNaN(n) ? n.toFixed(2) : v;
                };
                if (s.patronL !== undefined) setPatronL(formatLabVal(s.patronL));
                if (s.patronA !== undefined) setPatronA(formatLabVal(s.patronA));
                if (s.patronB !== undefined) setPatronB(formatLabVal(s.patronB));
                if (s.patronRed !== undefined) setPatronRed(s.patronRed);
                if (s.patronGreen !== undefined) setPatronGreen(s.patronGreen);
                if (s.patronBlue !== undefined) setPatronBlue(s.patronBlue);
                if (s.patronHex) setPatronHex(s.patronHex);
                if (s.inputMode) setInputMode(s.inputMode);
                if (s.maxResults) setMaxResults(s.maxResults);
                if (s.hasSearched) setHasSearched(true);
                if (s.searchResults?.length) setSearchResults(s.searchResults);
            }
        } catch (e) {
            console.error('Error restoring ColorMatch state', e);
        }
    }, []);

    // Save search state whenever it changes
    useEffect(() => {
        if (!hasSearched && !patronL && !patronA && !patronB) return;
        localStorage.setItem('color_match_restore', JSON.stringify({
            patronL, patronA, patronB, patronRed, patronGreen, patronBlue,
            patronHex, inputMode, searchResults, maxResults, hasSearched,
            selectedMatch: null, componentColors: [], prepareAmount: 1.0,
            sampleL: null, sampleA: null, sampleB: null, sampleDe: null,
            currentLote: '', technicalLog: [],
        }));
    }, [searchResults, patronL, patronA, patronB, inputMode, maxResults, hasSearched]);

    const handlePerformNewReading = async () => {
        const result = await measure();
        if (result) {
            const sl = result.color.L;
            const sa = result.color.a;
            const sb = result.color.b;

            setSampleL(sl.toString());
            setSampleA(sa.toString());
            setSampleB(sb.toString());

            // Recalcular Delta E
            const l_target = parseFloat(patronL);
            const a_target = parseFloat(patronA);
            const b_target = parseFloat(patronB);

            if (!isNaN(l_target)) {
                const de = deltaE2000(l_target, a_target, b_target, sl, sa, sb);
                setSampleDe(de);

                // Registrar medición en el historial
                logTechnicalStep('MEDICION',
                    { l: sl, a: sa, b: sb, de: de },
                    `Nueva lectura realizada. Delta E: ${de.toFixed(2)}`
                );
            }

            setShowReadingModal(false);
        }
    };

    // ----------------------------------------------------------------
    // Search formulas
    // ----------------------------------------------------------------
    const handleSearch = async (limitOverride?: number, labOverride?: { l: number; a: number; b: number }) => {
        const l = labOverride ? labOverride.l : parseFloat(patronL);
        const a = labOverride ? labOverride.a : parseFloat(patronA);
        const b = labOverride ? labOverride.b : parseFloat(patronB);
        const hasLab = !isNaN(l) && !isNaN(a) && !isNaN(b);
        const trimmedFormulaName = formulaNameSearch.trim();
        const hasFormulaName = trimmedFormulaName.length > 0;
        const hasClient = selectedClient !== null;

        if (!hasLab && !hasFormulaName && !hasClient) return;

        const limit = limitOverride ?? maxResults;
        console.log(`Iniciando búsqueda de color - L:${hasLab ? l : 'N/A'}, A:${hasLab ? a : 'N/A'}, B:${hasLab ? b : 'N/A'}, formula:${trimmedFormulaName || 'N/A'}, cliente:${selectedClient?.CODIGO ?? 'N/A'}, límite:${limit}`);
        setIsSearching(true);
        setHasSearched(true);
        setSearchResults([]);
        setSelectedMatch(null);
        setComponentColors([]);

        try {
            const token = localStorage.getItem('token');
            if (!token) {
                localStorage.removeItem('userData');
                navigate('/login');
                return;
            }

            const userDataStr = localStorage.getItem('userData');
            const userDataObj = userDataStr ? JSON.parse(userDataStr) : null;
            const headers: any = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
            };
            if (userDataObj?.idcliente) {
                headers['x-client-id'] = userDataObj.idcliente.toString();
            }

            const res = await fetch(`${API_BASE_URL}/api/color-match`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    ...(hasLab ? { l, a, b } : {}),
                    ...(hasFormulaName ? { formulaName: trimmedFormulaName } : {}),
                    ...(hasClient ? { clientId: selectedClient!.CODIGO } : {}),
                    limit,
                }),
            });

            if (res.ok) {
                const data: MatchResult[] = await res.json();
                console.log(`[COLORMATCH] Fórmulas encontradas: ${data.length}`);
                console.log('[COLORMATCH] Resultados recibidos del servidor:', JSON.stringify(data, null, 2));
                // data already sorted by deltaE from backend
                const processedResults = data.map(d => ({
                    ...d,
                    hex: labToHex(
                        parseFloat(d.formula.L || '0'),
                        parseFloat(d.formula.A || '0'),
                        parseFloat(d.formula.B || '0'),
                    ),
                }));
                console.log('[COLORMATCH] Resultados procesados con hex:', JSON.stringify(processedResults, null, 2));
                setSearchResults(processedResults);
            } else if (res.status === 401 || res.status === 403) {
                localStorage.removeItem('token');
                localStorage.removeItem('userData');
                navigate('/login');
            }
        } catch (err) {
            console.error('Error searching colors:', err);
        } finally {
            setIsSearching(false);
        }
    };

    // ----------------------------------------------------------------
    // Select a match → fetch component colors
    // ----------------------------------------------------------------
    const handleSelectMatch = async (match: MatchResult) => {
        console.log(`Seleccionando fórmula: ${match.formula.NOMBREFORMULA || match.formula.NOMBRE || 'Sin nombre'} (ΔE: ${match.deltaE.toFixed(2)})`);
        setSelectedMatch(match);
        setLoadingComponents(true);
        window.dispatchEvent(new CustomEvent('clear-chat'));

        const f = match.formula;

        // Inicializar historial técnico y Lote (sin generar lote automático)
        let loteParaUsar = '';
        if (match.source === 'personal') {
            if (Array.isArray(f.lotes) && f.lotes.length > 0) {
                const ultimo = f.lotes[f.lotes.length - 1];
                loteParaUsar = typeof ultimo === 'string' ? ultimo : (ultimo?.lote || ultimo?.LOTE || '');
            } else if (f.LOTE) {
                loteParaUsar = String(f.LOTE);
            }
        }
        console.log('[ColorMatch][currentLote] handleSelectMatch:', {
            formula: f.NOMBREFORMULA || f.NOMBRE,
            source: match.source,
            lotes: f.lotes,
            loteField: f.LOTE,
            loteParaUsar
        });
        setCurrentLote(loteParaUsar);

        logTechnicalStep('INICIO', {
            initialDeltaE: match.deltaE,
            lote: loteParaUsar,
            source: match.source
        }, `Inicio de ciclo técnico para formula ${f.NOMBREFORMULA || f.NOMBRE}`, loteParaUsar);
        // Collect component codes
        const codes: string[] = [];
        const baseCode = match.source === 'standard' ? f.RESERVA : f.CBASE;
        if (baseCode) codes.push(baseCode);
        for (let i = 1; i <= 13; i++) {
            if (f[`C${i}`]) codes.push(f[`C${i}`]);
        }
        for (let i = 1; i <= 6; i++) {
            if (f[`A${i}`]) codes.push(f[`A${i}`]);
        }
        for (let i = 1; i <= 5; i++) {
            if (f[`B${i}`]) codes.push(f[`B${i}`]);
        }
        console.log(`Solicitando colores para ${codes.length} componentes:`, codes);

        try {
            const token = localStorage.getItem('token');
            if (!token) {
                localStorage.removeItem('userData');
                navigate('/login');
                return;
            }

            const userDataStr = localStorage.getItem('userData');
            const userDataObj = userDataStr ? JSON.parse(userDataStr) : null;
            const headers: any = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
            };
            if (userDataObj?.idcliente) {
                headers['x-client-id'] = userDataObj.idcliente.toString();
            }

            const res = await fetch(`${API_BASE_URL}/api/componentes/colores`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ codigos: codes }),
            });
            if (res.ok) {
                const data: ComponentColor[] = await res.json();
                console.log(`Colores de componentes recibidos: ${data.length} componentes`);

                // FETCH DENSIDADES
                const resDens = await fetch(`${API_BASE_URL}/api/componentes/densidades`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ codigos: codes }),
                });
                let densityMap: Record<string, number> = {};
                if (resDens.ok) {
                    const dataDens = await resDens.json();
                    dataDens.forEach((item: any) => {
                        densityMap[item.CODIGO] = item.DENSIDAD || 1.0;
                    });
                }

                let colorantsSum = 0;

                // First pass to parse data and calculate colorants sum
                const parsedData = data.map(cc => {
                    const code = cc.code;
                    let quantity = 0;
                    let isBaseComponent = (code === baseCode);

                    if (!isBaseComponent) {
                        for (let i = 1; i <= 13; i++) {
                            if (f[`C${i}`] === code) { quantity = normalizeDecimal(f[`Q${i}`] || '0'); break; }
                        }
                        if (quantity === 0) {
                            for (let i = 1; i <= 6; i++) {
                                if (f[`A${i}`] === code) { quantity = normalizeDecimal(f[`AQ${i}`] || '0'); break; }
                            }
                        }
                        if (quantity === 0) {
                            for (let i = 1; i <= 5; i++) {
                                if (f[`B${i}`] === code) { quantity = normalizeDecimal(f[`BQ${i}`] || '0'); break; }
                            }
                        }
                        colorantsSum += quantity;
                    }

                    return { ...cc, preQuantity: quantity, isBaseComponent };
                });

                let totalRawMass = 0;
                let totalRawVolume = 0;

                // Assign base mass and calculate mixture density parts
                const componentsWithPhysics = parsedData.map(cc => {
                    let quantity = cc.preQuantity;
                    if (cc.isBaseComponent) {
                        quantity = 1000 - colorantsSum;
                    }
                    const rho = densityMap[cc.code] || 1.0;
                    const vol = quantity / rho;

                    totalRawMass += quantity;
                    totalRawVolume += vol;

                    return { ...cc, quantity, rho };
                });

                const calculatedMixtureDensity = totalRawVolume > 0 ? (totalRawMass / totalRawVolume) : 1.0;

                // Second pass to compute final quantities (ml) and sort
                const enrichedData = componentsWithPhysics.map(cc => {
                    const normalizedQty = Math.round(normalizeDecimal(cc.quantity) * 100) / 100;
                    const finalVol = cc.quantity * calculatedMixtureDensity;

                    return { ...cc, quantity: normalizedQty, ml: finalVol, isBaseComponent: cc.isBaseComponent };
                }).sort((a, b) => {
                    if (a.isBaseComponent && !b.isBaseComponent) return -1;
                    if (!a.isBaseComponent && b.isBaseComponent) return 1;
                    return (a.quantity || 0) - (b.quantity || 0);
                });

                console.log('Colores de componentes procesados (con densidades):', enrichedData);

                setComponentColors(enrichedData);
            }
        } catch (err) {
            console.error('Error fetching component colors:', err);
        } finally {
            setLoadingComponents(false);
        }
    };

    // Auto-update AI context when selection or colors change
    useEffect(() => {
        if (!selectedMatch || componentColors.length === 0) return;

        const f = selectedMatch.formula;
        const l = parseFloat(patronL);
        const a = parseFloat(patronA);
        const b = parseFloat(patronB);

        const currentSampleL = sampleL ? parseFloat(sampleL) : parseFloat(f.L || '0');
        const currentSampleA = sampleA ? parseFloat(sampleA) : parseFloat(f.A || '0');
        const currentSampleB = sampleB ? parseFloat(sampleB) : parseFloat(f.B || '0');
        const currentDe = sampleDe !== null ? sampleDe : selectedMatch.deltaE;

        const qcContext = {
            standard: {
                l, a, b,
                hex: labToHex(l, a, b),
                name: 'Patrón (Búsqueda de Color)',
            },
            sample: {
                l: currentSampleL,
                a: currentSampleA,
                b: currentSampleB,
                hex: sampleL ? labToHex(currentSampleL, currentSampleA, currentSampleB) : selectedMatch.hex,
                name: sampleL ? 'Muestra Ajustada (Nueva Lectura)' : (f.NOMBREFORMULA || f.NOMBRE || 'Fórmula Encontrada'),
            },
            dL: (currentSampleL - l).toFixed(2),
            dA: (currentSampleA - a).toFixed(2),
            dB: (currentSampleB - b).toFixed(2),
            de: currentDe.toFixed(2),
            formulaSource: selectedMatch.source,
            componentColors: componentColors.map(cc => {
                const totalQty = (cc.ml || 0) * (normalizeDecimal(prepareAmount) || 1.0);
                return {
                    code: cc.code,
                    color: cc.rgb,
                    isBase: cc.isBase,
                    baseType: cc.baseType,
                    quantity: cc.quantity, // Gramos por kilo (fórmula base)
                    calculatedQuantity: cc.calculatedQuantity ? cc.calculatedQuantity : Math.round(totalQty * 100) / 100, // Gramos totales para el volumen
                };
            }),
            timestamp: new Date().toISOString(),
            isMatchMode: true,
            prepareAmount: normalizeDecimal(prepareAmount),
            lote: currentLote,
            technicalLog: technicalLog
        };

        localStorage.setItem('color_match_restore', JSON.stringify({
            patronL, patronA, patronB, patronRed, patronGreen, patronBlue,
            patronHex, inputMode, searchResults, maxResults, hasSearched,
            selectedMatch, componentColors, prepareAmount,
            sampleL, sampleA, sampleB, sampleDe, currentLote, technicalLog,
        }));
        localStorage.setItem('qc_context', JSON.stringify(qcContext));
        window.dispatchEvent(new CustomEvent('qc-context-updated'));
    }, [selectedMatch, componentColors, patronL, patronA, patronB, prepareAmount, sampleL, sampleA, sampleB, sampleDe]);

    // ----------------------------------------------------------------
    // Send to Quality Control
    // ----------------------------------------------------------------
    const handleSendMatchToQC = (match: MatchResult, e: React.MouseEvent) => {
        e.stopPropagation();
        const f = match.formula;
        const l = parseFloat(patronL);
        const a = parseFloat(patronA);
        const b = parseFloat(patronB);

        const formulaComponents: ComponentColor[] = [];
        const baseCode = match.source === 'standard' ? f.RESERVA : f.CBASE;
        if (baseCode) {
            const qty = match.source === 'standard'
                ? parseFloat(f.QV1 || '0') / 1000
                : parseFloat(f.QBASE || '0') / 1000;
            formulaComponents.push({
                code: baseCode,
                rgb: '#555',
                isBase: true,
                baseType: 'white',
                quantity: qty || 1.0,
            });
        }
        for (let i = 1; i <= 13; i++) {
            if (f[`C${i}`]) {
                formulaComponents.push({
                    code: f[`C${i}`],
                    rgb: '#555',
                    isBase: false,
                    baseType: 'colorant',
                    quantity: parseFloat(f[`Q${i}`] || '0') / 1000,
                });
            }
        }

        const qcContext = {
            standard: {
                l, a, b,
                hex: labToHex(l, a, b),
                name: 'Patrón (Búsqueda de Color)',
            },
            sample: {
                l: parseFloat(f.L || '0'),
                a: parseFloat(f.A || '0'),
                b: parseFloat(f.B || '0'),
                hex: match.hex,
                name: f.NOMBREFORMULA || f.NOMBRE || 'Fórmula Encontrada',
            },
            dL: (parseFloat(f.L || '0') - l).toFixed(2),
            dA: (parseFloat(f.A || '0') - a).toFixed(2),
            dB: (parseFloat(f.B || '0') - b).toFixed(2),
            de: match.deltaE.toFixed(2),
            formulaSource: match.source,
            formulaName: f.NOMBREFORMULA || f.NOMBRE || 'Fórmula Encontrada',
            formulaProduct: f.LINEA_DEL_PRODUCTO || f.TIPO || 'Producto no especificado',
            prepareAmount: 1.0,
            componentColors: formulaComponents,
            timestamp: new Date().toISOString(),
        };

        localStorage.setItem('color_match_restore', JSON.stringify({
            patronL, patronA, patronB, patronRed, patronGreen, patronBlue,
            patronHex, inputMode, searchResults, maxResults, hasSearched,
            selectedMatch, componentColors, prepareAmount,
            sampleL, sampleA, sampleB, sampleDe, currentLote, technicalLog,
        }));
        localStorage.setItem('qc_context', JSON.stringify(qcContext));

        navigate('/quality-control', {
            state: {
                standardFromFormula: qcContext.standard,
                sampleFromQC: qcContext.sample,
                sourceFrom: 'color-match',
                returnTo: '/color-match',
                idFormula: f.id || f.ID || f.IDFORMULA ? String(f.id || f.ID || f.IDFORMULA) : undefined,
                lote: currentLote || undefined,
            },
        });
    };

    const handleSendToQC = () => {
        if (!selectedMatch) return;
        const f = selectedMatch.formula;
        const l = parseFloat(patronL);
        const a = parseFloat(patronA);
        const b = parseFloat(patronB);

        // Build QC context with component colors for AI
        const qcContext = {
            standard: {
                l, a, b,
                hex: labToHex(l, a, b),
                name: 'Patrón (Búsqueda de Color)',
            },
            sample: {
                l: parseFloat(f.L || '0'),
                a: parseFloat(f.A || '0'),
                b: parseFloat(f.B || '0'),
                hex: selectedMatch.hex,
                name: f.NOMBREFORMULA || f.NOMBRE || 'Fórmula Encontrada',
            },
            dL: (parseFloat(f.L || '0') - l).toFixed(2),
            dA: (parseFloat(f.A || '0') - a).toFixed(2),
            dB: (parseFloat(f.B || '0') - b).toFixed(2),
            de: selectedMatch.deltaE.toFixed(2),
            formulaSource: selectedMatch.source,
            formulaName: f.NOMBREFORMULA || f.NOMBRE || 'Fórmula Encontrada',
            formulaProduct: f.LINEA_DEL_PRODUCTO || f.TIPO || 'Producto no especificado',
            prepareAmount,
            componentColors: componentColors.map(cc => ({
                code: cc.code,
                color: cc.rgb,
                isBase: cc.isBase,
                baseType: cc.baseType,
                quantity: cc.ml ? cc.ml / 1000 : (cc.quantity || 0) / 1000, // assuming ml or g. litters = ml / 1000
                displayQuantity: (((cc.ml || 0) * (normalizeDecimal(prepareAmount) || 0)).toFixed(2)) + 'g'
            })),
            timestamp: new Date().toISOString(),
        };

        localStorage.setItem('color_match_restore', JSON.stringify({
            patronL, patronA, patronB, patronRed, patronGreen, patronBlue,
            patronHex, inputMode, searchResults, maxResults, hasSearched,
            selectedMatch, componentColors, prepareAmount,
            sampleL, sampleA, sampleB, sampleDe, currentLote, technicalLog,
        }));
        localStorage.setItem('qc_context', JSON.stringify(qcContext));

        navigate('/quality-control', {
            state: {
                standardFromFormula: {
                    l, a, b,
                    name: 'Patrón (Búsqueda de Color)',
                },
                sampleFromQC: {
                    l: parseFloat(f.L || '0'),
                    a: parseFloat(f.A || '0'),
                    b: parseFloat(f.B || '0'),
                    hex: selectedMatch.hex,
                    name: f.NOMBREFORMULA || f.NOMBRE || 'Fórmula Encontrada',
                },
                sourceFrom: 'color-match',
                returnTo: '/color-match',
                idFormula: f.id || f.ID || f.IDFORMULA ? String(f.id || f.ID || f.IDFORMULA) : undefined,
                lote: currentLote || undefined,
            },
        });
    };

    const handleOpenSaveModal = async () => {
        if (!selectedMatch) return;
        const f = selectedMatch.formula;
        const currentName = f.NOMBREFORMULA || f.NOMBRE || '';

        const userDataStr = localStorage.getItem('userData');
        const userDataObj = userDataStr ? JSON.parse(userDataStr) : null;
        const defaultClientId = userDataObj?.idcliente ? String(userDataObj.idcliente) : '';

        setSaveFormulaName(currentName);
        setSaveFormulaClientId(defaultClientId);
        setSaveFormulaLote('');
        setSaveModalError(null);
        setShowSaveClientDropdown(false);
        setShowSaveModal(true);

        let clients = saveClientsList;
        if (clients.length === 0) {
            try {
                const token = localStorage.getItem('token');
                if (token) {
                    const res = await fetch(`${API_BASE_URL}/api/clientes`, {
                        headers: { 'Authorization': `Bearer ${token}` }
                    });
                    if (res.ok) {
                        clients = await res.json();
                        setSaveClientsList(clients);
                    }
                }
            } catch (err) {
                console.error('Error cargando lista de clientes:', err);
            }
        }

        const matchedClient = clients.find((c) => String(c.CODIGO) === defaultClientId);
        setSaveClientSearchText(matchedClient ? matchedClient.NOMBRE : '');
    };

    const handleSaveTechnicalSession = async () => {
        if (!selectedMatch) return;

        const f = selectedMatch.formula;
        const trimmedName = saveFormulaName.trim();
        if (!trimmedName) {
            setSaveModalError('El nombre de la fórmula es obligatorio.');
            return;
        }

        if (selectedMatch.source === 'personal') {
            const originalName = (f.NOMBREFORMULA || f.NOMBRE || '').trim().toLowerCase();
            const originalClientId = f.IDCLIENTE !== undefined && f.IDCLIENTE !== null ? String(f.IDCLIENTE) : '';
            const currentUserStr = localStorage.getItem('userData');
            const currentUserObj = currentUserStr ? JSON.parse(currentUserStr) : null;
            const targetClientId = saveFormulaClientId || (currentUserObj?.idcliente ? String(currentUserObj.idcliente) : '');

            if (trimmedName.toLowerCase() === originalName && targetClientId === originalClientId) {
                setSaveModalError('Para una fórmula personal debes ingresar un nombre diferente o asignarla a otro cliente.');
                return;
            }
        }

        setSaveModalError(null);
        setIsSavingFormula(true);

        const body = {
            formulaName: trimmedName,
            formulaCode: f.CODIGO || '',
            lote: saveFormulaLote.trim(),
            clientId: saveFormulaClientId ? Number(saveFormulaClientId) : undefined,
            history: technicalLog,
            source: selectedMatch.source,
            originalFormulaId: f.id || f.ID,
            currentLab: {
                l: sampleL ? parseFloat(sampleL) : parseFloat(f.L || '0'),
                a: sampleA ? parseFloat(sampleA) : parseFloat(f.A || '0'),
                b: sampleB ? parseFloat(sampleB) : parseFloat(f.B || '0'),
            },
            currentDeltaE: sampleDe !== null ? sampleDe : selectedMatch.deltaE,
            componentQuantities: componentColors.map(cc => ({
                code: cc.code,
                calculatedQuantity: cc.calculatedQuantity || 0
            }))
        };

        try {
            const token = localStorage.getItem('token');
            if (!token) {
                localStorage.removeItem('userData');
                navigate('/login');
                return;
            }

            const userDataStr = localStorage.getItem('userData');
            const userDataObj = userDataStr ? JSON.parse(userDataStr) : null;
            const headers: any = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
            };
            if (userDataObj?.idcliente) {
                headers['x-client-id'] = userDataObj.idcliente.toString();
            }
            const res = await fetch(`${API_BASE_URL}/api/ajustes/guardar`, {
                method: 'POST',
                headers,
                body: JSON.stringify(body),
            });

            if (res.ok) {
                const data = await res.json();
                const newId = data?.id;
                const newLote = saveFormulaLote.trim();
                const targetClientId = saveFormulaClientId
                    ? Number(saveFormulaClientId)
                    : userDataObj?.idcliente;

                const updatedMatch: MatchResult = {
                    ...selectedMatch,
                    source: 'personal',
                    formula: {
                        ...selectedMatch.formula,
                        ID: newId ?? selectedMatch.formula.ID,
                        id: newId ?? selectedMatch.formula.id,
                        IDFORMULA: newId ?? selectedMatch.formula.IDFORMULA,
                        NOMBREFORMULA: trimmedName,
                        NOMBRE: trimmedName,
                        IDCLIENTE: targetClientId ?? selectedMatch.formula.IDCLIENTE,
                        LOTE: newLote,
                    },
                };

                setSearchResults((prevResults) =>
                    prevResults.map((m) => (m === selectedMatch ? updatedMatch : m))
                );
                setSelectedMatch(updatedMatch);

                if (newLote) {
                    setCurrentLote(newLote);
                }

                setShowSaveModal(false);
                setHasSavedNewFormula(true);
                setShowSaveSuccessModal(true);
            } else {
                const err = await res.json();
                setSaveModalError(err.error || 'Error al guardar la fórmula.');
            }
        } catch (error) {
            console.error('Error saving technical session:', error);
            setSaveModalError('Error de conexión al guardar la fórmula.');
        } finally {
            setIsSavingFormula(false);
        }
    };

    const handleReturnToResults = () => {
        setSelectedMatch(null);
        setComponentColors([]);
        setPrepareAmount(1.0);
        if (hasSavedNewFormula) {
            setHasSavedNewFormula(false);
            handleSearch();
        }
    };

    const handleConsultHistory = async () => {
        if (!currentLote) return;
        try {
            const token = localStorage.getItem('token');
            if (!token) {
                localStorage.removeItem('userData');
                navigate('/login');
                return;
            }

            const userDataStr = localStorage.getItem('userData');
            const userDataObj = userDataStr ? JSON.parse(userDataStr) : null;
            const headers: any = {
                'Authorization': `Bearer ${token}`
            };
            if (userDataObj?.idcliente) {
                headers['x-client-id'] = userDataObj.idcliente.toString();
            }
            const res = await fetch(`${API_BASE_URL}/api/ajustes/historial/${currentLote}`, {
                headers
            });
            if (res.ok) {
                const data = await res.json();
                setHistoryItems(data);
                setShowHistoryModal(true);
            }
        } catch (e) {
            console.error("Error fetching history", e);
        }
    };

    // ----------------------------------------------------------------
    // Render
    // ----------------------------------------------------------------
    return (
        <div className="min-h-screen bg-slate-50 dark:bg-[#0A0F14] text-slate-800 dark:text-slate-200 font-sans flex flex-col overflow-x-hidden">
            {/* Header */}
            <header className="fixed top-0 z-10 flex w-full items-center justify-between border-b border-black/10 bg-[#CC5200] shadow-lg px-4 py-4">
                <button onClick={() => {
                    if (selectedMatch) {
                        handleReturnToResults();
                    } else {
                        navigate('/', { state: { activeView: 'colorimetria' } });
                    }
                }} className="p-2 text-white hover:text-slate-200 transition-colors">
                    <ArrowLeft className="h-6 w-6 text-white" />
                </button>
                <h1 className="text-lg font-semibold uppercase tracking-tight flex items-center gap-2 text-white">
                    <Search className="h-5 w-5 text-white" />
                    Búsqueda de Color
                </h1>
                {hasSearched ? (
                    <button
                        onClick={() => {
                            setPatronL('');
                            setPatronA('');
                            setPatronB('');
                            setPatronRed('');
                            setPatronGreen('');
                            setPatronBlue('');
                            setPatronHex(null);
                            setSearchResults([]);
                            setHasSearched(false);
                            setSelectedMatch(null);
                            setComponentColors([]);
                            setPrepareAmount(1.0);
                            setSampleL(null);
                            setSampleA(null);
                            setSampleB(null);
                            setSampleDe(null);
                            console.log('[ColorMatch][currentLote] Resetear búsqueda: limpiando currentLote (valor previo:', currentLote, ')');
                            setCurrentLote('');
                            setTechnicalLog([]);
                            localStorage.removeItem('color_match_restore');
                        }}
                        className="p-2 text-white hover:text-white/80 transition-colors"
                        title="Resetear búsqueda"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="1 4 1 10 7 10" />
                            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                        </svg>
                    </button>
                ) : (
                    <div className="w-10" />
                )}
            </header>

            <main className="flex flex-col gap-4 pt-24 pb-8 px-4 max-w-lg mx-auto w-full flex-grow">
                {/* ========================== */}
                {/* Patron Input               */}
                {/* ========================== */}
                {/* ========================== */}
                {/* Patron Input & Search      */}
                {/* ========================== */}
                {!selectedMatch && (
                    <>
                        <div className="space-y-3">
                            <h2 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
                                Color a Buscar (Patrón)
                            </h2>

                            {/* Preview Swatch */}
                            <div className="flex items-center gap-4">
                                <div
                                    className="h-20 w-20 rounded-2xl border-2 border-slate-300 dark:border-slate-700 shadow-2xl transition-colors flex items-center justify-center flex-shrink-0 overflow-hidden"
                                    style={
                                        patronHex
                                            ? { backgroundColor: patronHex }
                                            : {
                                                backgroundColor: '#ffffff',
                                                backgroundImage:
                                                    'linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)',
                                                backgroundSize: '16px 16px',
                                                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                                            }
                                    }
                                >
                                    {!patronHex && (
                                        <Target className="h-6 w-6 text-slate-700" />
                                    )}
                                </div>
                                <div className="flex-1 space-y-1">
                                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                                        {patronHex ? 'Vista previa del color' : 'Ingresa valores L*a*b*'}
                                    </p>
                                    {patronHex && (
                                        <p className="text-[13px] text-slate-700 dark:text-slate-300 font-mono font-bold uppercase tracking-wider">
                                            L: {parseFloat(patronL).toFixed(2)} | a: {parseFloat(patronA).toFixed(2)} | b: {parseFloat(patronB).toFixed(2)}
                                        </p>
                                    )}
                                    <p className="text-[10px] text-slate-600">{patronHex || ''}</p>
                                </div>
                            </div>

                            {/* Mode Selector */}
                            <div className="flex gap-2">
                                <button
                                    onClick={() => setInputMode('manual')}
                                    className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all border ${inputMode === 'manual'
                                        ? 'bg-[#CC5200]/20 border-[#CC5200]/50 text-[#CC5200]'
                                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-800 text-slate-500 hover:border-slate-400 dark:hover:border-slate-600'
                                        }`}
                                >
                                    <Keyboard className="h-3.5 w-3.5" />
                                    Manual
                                </button>
                                <button
                                    onClick={() => {
                                        setInputMode('device');
                                        handleDeviceCapture();
                                    }}
                                    className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all border ${inputMode === 'device'
                                        ? 'bg-[#CC5200]/20 border-[#CC5200]/50 text-[#CC5200]'
                                        : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-800 text-slate-500 hover:border-slate-400 dark:hover:border-slate-600'
                                        }`}
                                >
                                    <Scan className="h-3.5 w-3.5" />
                                    Dispositivo
                                </button>
                            </div>

                            {/* Manual LAB inputs */}
                            <AnimatePresence>
                                {inputMode === 'manual' && (
                                    <motion.div
                                        initial={{ height: 0, opacity: 0 }}
                                        animate={{ height: 'auto', opacity: 1 }}
                                        exit={{ height: 0, opacity: 0 }}
                                        className="overflow-visible"
                                    >
                                        <div className="space-y-3 pt-2 pb-2">
                                            <div className="flex flex-col gap-1">
                                                <label className="text-[10px] font-bold uppercase tracking-widest ml-1 text-slate-600 dark:text-slate-400">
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
                                                            clientInputRef.current?.focus();
                                                        }
                                                    }}
                                                    onFocus={(e) => e.target.select()}
                                                    placeholder="Ej: Rojo Carmín..."
                                                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl py-2.5 px-3 text-sm text-slate-900 dark:text-white outline-none transition-all focus:border-[#CC5200]/50"
                                                />
                                            </div>

                                            <div className="flex flex-col gap-1 relative">
                                                <label className="text-[10px] font-bold uppercase tracking-widest ml-1 text-slate-600 dark:text-slate-400">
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
                                                                console.log('[CLIENT-SEARCH] Enter/Return presionado, seleccionando:', first);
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
                                                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl py-2.5 px-3 pr-8 text-sm text-slate-900 dark:text-white outline-none transition-all focus:border-[#CC5200]/50"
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
                                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs font-bold"
                                                            title="Limpiar cliente"
                                                        >
                                                            ✕
                                                        </button>
                                                    )}
                                                </div>

                                                {showClientDropdown && (
                                                    <div className="absolute left-0 right-0 top-full mt-1 z-30 max-h-48 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-lg">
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
                                                                    className={`w-full text-left px-3 py-2 text-xs transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 ${idx === 0
                                                                        ? 'bg-[#CC5200]/10 dark:bg-[#CC5200]/20 text-[#CC5200] font-semibold'
                                                                        : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                                                        }`}
                                                                >
                                                                    {c.NOMBRE}
                                                                </button>
                                                            ))
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-2">
                                            {[
                                                { label: 'L*', value: patronL },
                                                { label: 'a*', value: patronA },
                                                { label: 'b*', value: patronB },
                                            ].map((field) => (
                                                <div key={field.label} className="flex flex-col gap-1">
                                                    <label className="text-[10px] font-bold uppercase tracking-widest ml-1 text-slate-600 dark:text-slate-400">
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
                                                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl py-3 px-3 text-center text-sm font-mono text-slate-900 dark:text-white outline-none transition-all focus:border-[#CC5200]/50"
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                        <div className="relative my-4">
                                            <div className="absolute inset-0 flex items-center">
                                                <div className="w-full border-t border-slate-300 dark:border-slate-800" />
                                            </div>
                                            <div className="relative flex justify-center">
                                                <span className="bg-slate-50 dark:bg-[#0A0F14] px-3 text-[10px] font-bold text-slate-500 uppercase tracking-widest">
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
                                                    <label className="text-[10px] font-bold uppercase tracking-widest ml-1 text-slate-600 dark:text-slate-400">
                                                        {field.label}
                                                    </label>
                                                    <input
                                                        ref={field.label === 'L*' ? lInputRef : undefined}
                                                        type="number"
                                                        min="0"
                                                        max={field.max}
                                                        step={field.step}
                                                        value={field.value}
                                                        onChange={(e) => handleRgbChange(field.label, e.target.value)}
                                                        onFocus={(e) => e.target.select()}
                                                        placeholder="0"
                                                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl py-3 px-3 text-center text-sm font-mono text-slate-900 dark:text-white outline-none transition-all focus:border-[#CC5200]/50"
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>

                        {/* Results count selector */}
                        <div className="flex items-center gap-3">
                            <div className="flex items-center gap-2 flex-1">
                                <Sliders className="h-3.5 w-3.5 text-[#a38105]" />
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Resultados:</span>
                            </div>
                            <div className="flex gap-1.5">
                                {[5, 10, 20, 50].map((n) => (
                                    <button
                                        key={n}
                                        onClick={() => {
                                            setMaxResults(n);
                                            handleSearch(n);
                                        }}
                                        className={`px-3 py-1.5 rounded-lg text-[10px] font-bold transition-all border ${maxResults === n
                                            ? 'bg-[#a38105]/20 border-[#a38105]/50 text-[#d4af37]'
                                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-800 text-slate-500 hover:border-slate-400 dark:hover:border-slate-600'
                                            }`}
                                    >
                                        {n}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Search Button */}
                        <motion.button
                            whileTap={{ scale: 0.97 }}
                            onClick={() => handleSearch()}
                            disabled={(!patronHex && !formulaNameSearch.trim() && !selectedClient) || isSearching}
                            className={`w-full flex items-center justify-center gap-3 py-4 rounded-2xl font-bold text-xs uppercase tracking-widest transition-all shadow-xl ${(patronHex || formulaNameSearch.trim() || selectedClient) && !isSearching
                                ? 'bg-[#CC5200] text-white dark:text-white shadow-[#CC5200]/30 hover:bg-[#CC5200]/80 active:shadow-none'
                                : 'bg-white dark:bg-white text-slate-600 border border-slate-300 dark:border-slate-800 cursor-not-allowed'
                                }`}
                        >
                            {isSearching ? (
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
                    </>
                )}


                {/* ========================== */}
                {/* Results List               */}
                {/* ========================== */}
                <AnimatePresence>
                    {hasSearched && (
                        <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="space-y-3"
                        >
                            {isSearching ? (
                                <div className="flex flex-col items-center justify-center gap-3 py-10">
                                    <div className="h-7 w-7 rounded-full border-2 border-[#CC5200] border-t-transparent animate-spin" />
                                    <span className="text-xs font-bold uppercase tracking-widest text-slate-500">Buscando ...</span>
                                </div>
                            ) : (
                                <>
                                    <h2 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">
                                        {searchResults.length > 0
                                            ? `${searchResults.length} fórmulas más cercanas`
                                            : 'No se encontraron coincidencias'}
                                    </h2>

                                    {searchResults.map((match, index) => {
                                // Hide other formulas when one is selected
                                if (selectedMatch && selectedMatch !== match) {
                                    return null;
                                }
                                const isSelected = selectedMatch === match;
                                const lastLote = match.source === 'personal'
                                    ? (Array.isArray(match.formula.lotes) && match.formula.lotes.length > 0
                                        ? (typeof match.formula.lotes[match.formula.lotes.length - 1] === 'string'
                                            ? match.formula.lotes[match.formula.lotes.length - 1]
                                            : (match.formula.lotes[match.formula.lotes.length - 1]?.lote || match.formula.lotes[match.formula.lotes.length - 1]?.LOTE || ''))
                                        : (match.formula.LOTE ? String(match.formula.LOTE) : ''))
                                    : '';
                                return (
                                    <motion.div
                                        key={`${match.source}-${match.formula.id || match.formula.ID}-${index}`}
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: index * 0.04 }}
                                        onClick={() => handleSelectMatch(match)}
                                        className={`rounded-2xl border overflow-hidden cursor-pointer transition-all active:scale-[0.98] ${isSelected
                                            ? 'border-[#a38105]/50 bg-[#a38105]/5 shadow-lg shadow-[#a38105]/10'
                                            : 'border-slate-300 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/40 hover:border-slate-400 dark:hover:border-slate-600'
                                            }`}
                                    >
                                        <div className="flex">
                                            {/* Color swatch */}
                                            <div
                                                className="w-12 sm:w-16 min-w-[3rem] sm:min-w-[4rem] border-r border-slate-300 dark:border-slate-800/50"
                                                style={{ backgroundColor: match.hex }}
                                            />
                                            <div className="flex-1 p-4">
                                                <div className="flex items-start justify-between">
                                                    <div className="flex-1 min-w-0 pr-2">
                                                        <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2 leading-tight">
                                                            {match.formula.NOMBREFORMULA || match.formula.NOMBRE || 'Sin nombre'}
                                                        </h3>
                                                        {match.source === 'personal' && (match.formula.cliente?.NOMBRE || match.formula.CLIENTE || match.formula.NOMBRECLIENTE || match.formula.clienteNombre || match.formula.NOMBRECLI) && (
                                                            <p className="text-[8px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                                                {match.formula.cliente?.NOMBRE || match.formula.CLIENTE || match.formula.NOMBRECLIENTE || match.formula.clienteNombre || match.formula.NOMBRECLI}
                                                            </p>
                                                        )}
                                                        <div className="flex items-center gap-2 mt-1">
                                                            {match.source === 'standard' ? (
                                                                <>
                                                                    <span className="text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border bg-[#a38105]/20 text-[#d4af37] border-[#a38105]/30">
                                                                        STANDARD
                                                                    </span>
                                                                    {match.formula.marca?.NOMBRE && (
                                                                        <span className="text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border bg-blue-900/20 text-blue-400 border-blue-900/30">
                                                                            {match.formula.marca.NOMBRE}
                                                                        </span>
                                                                    )}
                                                                    {match.formula.producto?.PRODUCTO && (
                                                                        <span className="text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border bg-emerald-900/20 text-black border-emerald-900/30">
                                                                            {match.formula.producto.PRODUCTO}
                                                                        </span>
                                                                    )}
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <span className="text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700">
                                                                        PERSONAL
                                                                    </span>
                                                                    {match.formula.PRODUCTO && (
                                                                        <span className="text-[8px] font-bold px-1.5 py-0.5 rounded uppercase border bg-emerald-900/20 text-black border-emerald-900/30">
                                                                            {match.formula.PRODUCTO}
                                                                        </span>
                                                                    )}
                                                                </>
                                                            )}
                                                            {match.source === 'standard' && match.formula.CODIGO && (
                                                                <span className="text-[11px] text-slate-600 font-mono">
                                                                    {match.formula.CODIGO}
                                                                </span>
                                                            )}
                                                        </div>
                                                        {match.source === 'personal' && (match.formula.CODIGO || lastLote) && (
                                                            <div className="flex items-center gap-2 mt-1">
                                                                {match.formula.CODIGO && (
                                                                    <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                                                                        {match.formula.CODIGO}
                                                                    </span>
                                                                )}
                                                                {lastLote && (
                                                                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#a38105]/15 text-[#8a6c03] dark:text-[#d4af37] border border-[#a38105]/30 uppercase">
                                                                        Lote: {lastLote}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="text-right flex-shrink-0 ml-3">
                                                        <span className="text-lg font-mono font-black text-[#d4af37]">
                                                            {match.deltaE.toFixed(2)}
                                                        </span>
                                                        <p className="text-[8px] text-slate-600 font-bold uppercase tracking-widest">ΔE 2000</p>
                                                    </div>
                                                </div>
                                                {/* LAB values & Actions */}
                                                <div className="flex items-end justify-between mt-2">
                                                    <div className="flex gap-4">
                                                        <span className="text-xs text-slate-500 font-mono font-medium">L:{parseFloat(match.formula.L || '0').toFixed(1)}</span>
                                                        <span className="text-xs text-slate-500 font-mono font-medium">a:{parseFloat(match.formula.A || '0').toFixed(1)}</span>
                                                        <span className="text-xs text-slate-500 font-mono font-medium">b:{parseFloat(match.formula.B || '0').toFixed(1)}</span>
                                                    </div>
                                                    <button
                                                        onClick={(e) => handleSendMatchToQC(match, e)}
                                                        className="px-4 py-2 bg-[#CC5200] text-white text-[10px] font-bold uppercase tracking-widest rounded-lg hover:bg-[#CC5200]/80 transition-colors shadow-md shadow-[#CC5200]/20 active:scale-95"
                                                    >
                                                        QC
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Rank badge */}
                                        <div className="absolute top-2 left-2 h-5 w-5 rounded-full bg-[#a38105]/20 border border-[#a38105]/30 flex items-center justify-center">
                                            <span className="text-[9px] font-bold text-[#d4af37]">{index + 1}</span>
                                        </div>
                                    </motion.div>
                                );
                            })}
                                </>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* ========================== */}
                {/* Selected Formula Detail    */}
                {/* ========================== */}
                <AnimatePresence>
                    {selectedMatch && (
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95, y: 20 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: 20 }}
                            className="space-y-4"
                        >
                            {/* Comparison Bar */}
                            <div className="w-full h-16 rounded-2xl overflow-hidden relative flex border border-slate-300 dark:border-slate-700/50 shadow-lg">
                                <div
                                    className="w-1/2 relative flex items-start justify-center pt-1"
                                    style={{ backgroundColor: patronHex || 'transparent' }}
                                >
                                    <span className={`text-[8px] font-black px-2 py-0.5 rounded-full uppercase tracking-widest ${isLightColor(patronHex) ? 'bg-black/40 text-white' : 'bg-white/80 text-black'}`}>Patrón</span>
                                </div>
                                <div
                                    className="w-1/2 relative flex items-start justify-center pt-1 border-l border-white/20"
                                    style={{ backgroundColor: selectedMatch.hex }}
                                >
                                    <span className={`text-[8px] font-black px-2 py-0.5 rounded-full uppercase tracking-widest ${isLightColor(selectedMatch.hex) ? 'bg-black/40 text-white' : 'bg-white/80 text-black'}`}>Fórmula</span>
                                </div>
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <div className="bg-[#0A0F14] rounded-full px-4 py-1 text-[11px] font-black border border-[#a38105]/40 shadow-lg text-[#d4af37]">
                                        ΔE: {selectedMatch.deltaE.toFixed(2)}
                                    </div>
                                </div>
                            </div>

                            {/* Technical Log Info */}
                            <div className="bg-white dark:bg-slate-900/80 border border-slate-300 dark:border-slate-800/80 rounded-2xl p-4 flex items-center justify-between shadow-lg">
                                <div className="flex items-center gap-3">
                                    <div className="h-10 w-10 bg-[#a38105]/15 rounded-xl flex items-center justify-center border border-[#a38105]/30">
                                        <Layers className="h-5 w-5 text-[#d4af37]" />
                                    </div>
                                    <div>
                                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Lote de Trabajo</p>
                                        <p className="text-sm font-mono font-bold text-slate-900 dark:text-white uppercase">{currentLote || 'SIN LOTES'}</p>
                                    </div>
                                </div>
                                {currentLote && (
                                    <div className="text-right flex flex-col items-end gap-1">
                                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Estado</p>
                                        <button
                                            onClick={handleConsultHistory}
                                            className="px-3 py-1 bg-[#a38105]/15 border border-[#a38105]/30 rounded-lg text-[10px] font-bold text-[#d4af37] hover:bg-[#a38105]/30 transition-all flex items-center gap-1.5"
                                        >
                                            <Search className="h-3 w-3" />
                                            Ver Historial
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* Quantity Input */}
                            <div className="bg-slate-100 dark:bg-slate-900/40 rounded-2xl border border-slate-300 dark:border-slate-800/80 p-4 space-y-3">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                        <Layers className="h-3.5 w-3.5 text-[#a38105]" />
                                        Cantidad a Preparar
                                    </h3>
                                    <span className="text-[10px] font-bold text-[#a38105] uppercase">Litros (LT)</span>
                                </div>
                                <div className="relative">
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        enterKeyHint="done"
                                        value={prepareAmount}
                                        onChange={(e) => setPrepareAmount(e.target.value)}
                                        onFocus={(e) => e.target.select()}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.currentTarget.blur();
                                            }
                                        }}
                                        onBlur={() => {
                                            const val = normalizeDecimal(prepareAmount);
                                            if (val <= 0) setPrepareAmount(1.0);
                                        }}
                                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl py-4 px-4 text-center text-xl font-mono font-black text-slate-900 dark:text-white outline-none focus:border-[#CC5200]/50 transition-all"
                                    />
                                    <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
                                        <span className="text-xs font-bold text-slate-600 uppercase tracking-widest">LT</span>
                                    </div>
                                </div>
                            </div>

                            {/* Component Colors & Formula Tabs */}
                            <div className="bg-slate-100 dark:bg-slate-900/60 rounded-2xl border border-slate-300 dark:border-slate-800/80 p-4 space-y-3">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                        <Beaker className="h-3.5 w-3.5 text-[#a38105]" />
                                        Componentes de la Fórmula
                                    </h3>
                                </div>

                                {/* Tabs Navigation */}
                                <div className="flex overflow-x-auto no-scrollbar border-b border-slate-300 dark:border-slate-800 -mx-1 px-1 gap-1">
                                    {[
                                        { id: 'mezcla', label: 'Muestra', icon: Droplets },
                                        { id: 'lab', label: 'Colorimetría', icon: Activity },
                                        ...(isSuper ? [
                                            { id: 'procesos', label: 'Procesos', icon: ClipboardList },
                                            { id: 'obs', label: 'Notas', icon: MessageSquare },
                                        ] : []),
                                        { id: 'fichatecnica', label: 'F. Técnica', icon: FileText },
                                        { id: 'fichaseguridad', label: 'F. Seguridad', icon: AlertTriangle },
                                    ].map(tab => {
                                        const Icon = tab.icon;
                                        const isActive = formulaTab === tab.id;
                                        return (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                onClick={() => setFormulaTab(tab.id as any)}
                                                className={`flex items-center gap-1.5 px-3 py-2 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap border-b-2 transition-colors ${
                                                    isActive
                                                        ? 'border-[#CC5200] text-[#CC5200]'
                                                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                                }`}
                                            >
                                                <Icon className="h-3.5 w-3.5" />
                                                {tab.label}
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Tab: Muestra */}
                                {formulaTab === 'mezcla' && (
                                    loadingComponents ? (
                                        <div className="flex items-center gap-3 py-4 justify-center">
                                            <div className="h-4 w-4 rounded-full border-2 border-[#CC5200] border-t-transparent animate-spin" />
                                            <span className="text-[10px] text-slate-500 uppercase tracking-widest">Cargando componentes...</span>
                                        </div>
                                    ) : !isSuper ? (
                                        <div className="p-6 text-center border border-dashed border-slate-300 dark:border-slate-800 rounded-xl flex flex-col items-center justify-center gap-1">
                                            <Beaker className="h-6 w-6 opacity-20 mb-1 text-slate-400" />
                                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Fórmula Confidencial</p>
                                            <p className="text-[9px] text-slate-500 max-w-xs mx-auto">Su cuenta no tiene privilegios para visualizar los componentes o pigmentos detallados de esta fórmula.</p>
                                        </div>
                                    ) : componentColors.length > 0 ? (
                                        <div className="space-y-2">
                                            {componentColors.map((cc, idx) => (
                                                <div key={idx} className="flex items-center gap-3 bg-slate-100 dark:bg-slate-950/60 p-3 rounded-xl border border-slate-300 dark:border-slate-800/40">
                                                    <div
                                                        className="h-8 w-8 rounded-lg flex-shrink-0 shadow-inner border border-white/10"
                                                        style={{
                                                            backgroundColor: cc.baseType === 'white' ? '#ffffff' : cc.baseType === 'transparent' ? '#ffffff' : (cc.rgb || '#555'),
                                                            backgroundImage: cc.baseType === 'transparent'
                                                                ? 'linear-gradient(45deg, #aaa 25%, transparent 25%), linear-gradient(-45deg, #aaa 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #aaa 75%), linear-gradient(-45deg, transparent 75%, #aaa 75%)'
                                                                : undefined,
                                                            backgroundSize: cc.baseType === 'transparent' ? '8px 8px' : undefined,
                                                            backgroundPosition: cc.baseType === 'transparent' ? '0 0, 0 4px, 4px -4px, -4px 0px' : undefined,
                                                        }}
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-[15px] font-bold text-slate-900 dark:text-white truncate">{cc.code}</p>
                                                        <p className="text-[8px] font-bold uppercase text-slate-500">
                                                            {cc.isBase
                                                                ? cc.baseType === 'white' ? 'Base Blanca'
                                                                    : cc.baseType === 'transparent' ? 'Base Transparente'
                                                                        : 'Base'
                                                                : 'Colorante'
                                                            }
                                                        </p>
                                                    </div>
                                                    <div className="text-[18px] font-bold text-[#8a6c03] dark:text-[#b8941c] text-right">
                                                        {cc.calculatedQuantity !== undefined
                                                            ? cc.calculatedQuantity.toFixed(2)
                                                            : (((cc.ml || 0) * (normalizeDecimal(prepareAmount) || 0)).toFixed(2))
                                                        }g
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="text-[10px] text-slate-600 italic text-center py-2">Sin información de color para los componentes.</p>
                                    )
                                )}

                                {/* Tab: Colorimetría */}
                                {formulaTab === 'lab' && (
                                    <div className="space-y-3 pt-1">
                                        <div className="flex items-center justify-between px-1">
                                            <h4 className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                                                Comparativa CIELAB
                                            </h4>
                                        </div>
                                        <div className="rounded-xl overflow-hidden border border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-950/60">
                                            <div className="grid grid-cols-4 bg-slate-200/70 dark:bg-slate-900 border-b border-slate-300 dark:border-slate-800">
                                                {[
                                                    { label: '', cls: 'text-slate-500' },
                                                    { label: 'L*', cls: 'text-slate-900 dark:text-white' },
                                                    { label: 'a*', cls: 'text-emerald-500' },
                                                    { label: 'b*', cls: 'text-amber-500' },
                                                ].map((h, i) => (
                                                    <div key={i} className={`p-2.5 text-center text-[10px] font-bold uppercase tracking-widest ${i < 3 ? 'border-r border-slate-300 dark:border-slate-800' : ''} ${h.cls}`}>
                                                        {h.label}
                                                    </div>
                                                ))}
                                            </div>
                                            {[
                                                { label: 'Patrón', labelCls: 'text-[#CC5200]', l: patronL, a: patronA, b: patronB },
                                                { label: 'Fórmula', labelCls: 'text-amber-600 dark:text-[#d4af37]', l: selectedMatch.formula?.L, a: selectedMatch.formula?.A, b: selectedMatch.formula?.B },
                                            ].map((row, idx) => (
                                                <div key={row.label} className={`grid grid-cols-4 ${idx === 0 ? 'border-b border-slate-300 dark:border-slate-800' : ''}`}>
                                                    <div className="p-3 text-center border-r border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40">
                                                        <span className={`text-[10px] font-bold uppercase tracking-widest ${row.labelCls}`}>{row.label}</span>
                                                    </div>
                                                    <div className="p-3 text-center border-r border-slate-300 dark:border-slate-800 font-mono text-xs font-bold text-slate-900 dark:text-white">
                                                        {normalizeDecimal(row.l).toFixed(2)}
                                                    </div>
                                                    <div className="p-3 text-center border-r border-slate-300 dark:border-slate-800 font-mono text-xs font-bold text-emerald-500 bg-slate-50/50 dark:bg-slate-900/20">
                                                        {normalizeDecimal(row.a).toFixed(2)}
                                                    </div>
                                                    <div className="p-3 text-center font-mono text-xs font-bold text-amber-500">
                                                        {normalizeDecimal(row.b).toFixed(2)}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        {/* Delta E single-line card */}
                                        <div className="rounded-xl border border-[#CC5200]/30 bg-white dark:bg-slate-950/60 px-4 py-3 flex items-center justify-between gap-4">
                                            <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#CC5200]">
                                                Delta E
                                            </span>
                                            <span className="font-mono text-2xl sm:text-3xl font-black tracking-tighter text-slate-900 dark:text-white">
                                                {selectedMatch.deltaE.toFixed(2)}
                                            </span>
                                        </div>
                                    </div>
                                )}

                                {/* Tab: Procesos (solo isSuper) */}
                                {formulaTab === 'procesos' && isSuper && (() => {
                                    const f = selectedMatch.formula || {};
                                    const processes = [
                                        { id: 1, text: f.PROCESOS },
                                        { id: 2, text: f.PROCESOS2 },
                                        { id: 3, text: f.PROCESOS3 },
                                        { id: 4, text: f.PROCESOS4 },
                                    ].filter(p => p.text);

                                    return processes.length > 0 ? (
                                        <div className="space-y-3 pt-1">
                                            {processes.map((proc, idx) => (
                                                <div key={idx} className="p-3.5 rounded-xl bg-white dark:bg-slate-950/60 border border-slate-300 dark:border-slate-800/80">
                                                    <div className="flex items-center gap-2 mb-1.5">
                                                        <span className="h-5 w-5 rounded-lg text-[9px] font-black flex items-center justify-center bg-[#CC5200]/15 text-[#CC5200]">
                                                            {proc.id}
                                                        </span>
                                                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                                                            Paso del Proceso
                                                        </span>
                                                    </div>
                                                    <p className="text-xs leading-relaxed font-medium text-slate-700 dark:text-slate-300 whitespace-pre-line">
                                                        {proc.text}
                                                    </p>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="py-10 text-center">
                                            <ClipboardList className="h-8 w-8 mx-auto mb-2 opacity-20 text-slate-400" />
                                            <p className="text-xs font-medium italic text-slate-500">No hay procesos registrados.</p>
                                        </div>
                                    );
                                })()}

                                {/* Tab: Notas (solo isSuper) */}
                                {formulaTab === 'obs' && isSuper && (
                                    selectedMatch.formula?.OBSERVACIONES ? (
                                        <div className="p-4 rounded-xl bg-white dark:bg-slate-950/60 border border-slate-300 dark:border-slate-800/80">
                                            <div className="flex items-center gap-2 mb-2">
                                                <MessageSquare className="h-3.5 w-3.5 text-[#CC5200]" />
                                                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Observaciones</span>
                                            </div>
                                            <p className="text-xs leading-relaxed whitespace-pre-line font-medium italic text-slate-700 dark:text-slate-300">
                                                "{selectedMatch.formula.OBSERVACIONES}"
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="py-10 text-center">
                                            <MessageSquare className="h-8 w-8 mx-auto mb-2 opacity-20 text-slate-400" />
                                            <p className="text-xs font-medium italic text-slate-500">No hay observaciones.</p>
                                        </div>
                                    )
                                )}

                                {/* Tab: Ficha Técnica */}
                                {formulaTab === 'fichatecnica' && (
                                    <div ref={pdfContainerRef} className="flex flex-col items-center p-2 max-h-[500px] overflow-y-auto">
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

                                {/* Tab: Ficha Seguridad */}
                                {formulaTab === 'fichaseguridad' && (
                                    <div ref={pdfContainerRef} className="flex flex-col items-center p-2 max-h-[500px] overflow-y-auto">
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

                            {isSuper && (
                                <div className="grid grid-cols-1 gap-3">
                                    <motion.button
                                        whileTap={{ scale: 0.97 }}
                                        onClick={handleOpenSaveModal}
                                        className="flex items-center justify-center gap-3 py-4 rounded-2xl bg-[#CC5200] text-white font-bold text-xs uppercase tracking-widest shadow-xl shadow-[#CC5200]/30 active:shadow-none transition-all hover:bg-[#CC5200]/80"
                                    >
                                        <Check className="h-4 w-4" />
                                        Guardar Fórmula
                                    </motion.button>
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </main>

            {/* Loading overlay */}
            <AnimatePresence>
                {isMeasuring && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#0A0F14]/90 backdrop-blur-sm"
                    >
                        <div className="relative mb-6">
                            <div className="h-20 w-20 rounded-full border-4 border-[#CC5200]/20" />
                            <div className="absolute top-0 left-0 h-20 w-20 animate-spin rounded-full border-4 border-[#CC5200] border-t-transparent" />
                        </div>
                        <h3 className="text-xl font-bold text-white tracking-tight">Capturando Color...</h3>
                        <p className="text-orange-200 text-sm mt-2 font-medium tracking-widest animate-pulse">Realizando lectura de color</p>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Modal de Nueva Lectura después de sugerencia IA */}
            <AnimatePresence>
                {showReadingModal && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0A0F14]/90 backdrop-blur-md px-6"
                    >
                        <motion.div
                            initial={{ scale: 0.9, y: 20 }}
                            animate={{ scale: 1, y: 0 }}
                            className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800/80 rounded-3xl p-8 shadow-2xl flex flex-col items-center text-center"
                        >
                            <div className="h-16 w-16 bg-[#a38105]/15 rounded-2xl flex items-center justify-center mb-6 border border-[#a38105]/30">
                                <Scan className="h-8 w-8 text-[#d4af37]" />
                            </div>
                            <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Ajuste técnico aplicado</h3>
                            <p className="text-sm text-slate-600 dark:text-slate-400 mb-8 leading-relaxed">
                                He agregado los pigmentos sugeridos por la IA a la mezcla. ¿Deseas realizar una nueva lectura con el dispositivo para verificar el nuevo Delta E?
                            </p>

                            <div className="flex flex-col w-full gap-3">
                                <button
                                    onClick={() => handlePerformNewReading()}
                                    className="w-full py-4 rounded-2xl bg-[#CC5200] text-slate-900 dark:text-white font-bold text-xs uppercase tracking-widest shadow-xl shadow-[#CC5200]/30 active:scale-95 transition-all flex items-center justify-center gap-3 hover:bg-[#CC5200]/80"
                                >
                                    <Sparkles className="h-4 w-4" />
                                    Aceptar hacer la lectura
                                </button>
                                <button
                                    onClick={() => setShowReadingModal(false)}
                                    className="w-full py-4 rounded-2xl bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold text-xs uppercase tracking-widest hover:bg-slate-300 dark:hover:bg-slate-700 hover:text-slate-900 dark:text-white transition-all"
                                >
                                    Cancelar
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Modal de Historial de Ajustes */}
            <AnimatePresence>
                {showHistoryModal && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[200] flex items-center justify-center bg-[#0A0F14]/95 backdrop-blur-xl px-4 py-8"
                    >
                        <motion.div
                            initial={{ scale: 0.95, y: 20 }}
                            animate={{ scale: 1, y: 0 }}
                            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-[2.5rem] shadow-2xl flex flex-col max-h-full overflow-hidden"
                        >
                            {/* Header Modal */}
                            <div className="p-6 border-b border-slate-300 dark:border-slate-800 flex items-center justify-between flex-shrink-0">
                                <div>
                                    <h3 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight uppercase">Historial de Ajustes</h3>
                                    <p className="text-[10px] text-slate-500 font-bold tracking-widest uppercase mt-1">Lote: {currentLote}</p>
                                </div>
                                <button
                                    onClick={() => setShowHistoryModal(false)}
                                    className="p-3 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 rounded-2xl text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:text-white transition-all border border-slate-300 dark:border-slate-700"
                                >
                                    <ArrowLeft className="h-5 w-5 rotate-90 sm:rotate-0" />
                                </button>
                            </div>

                            {/* Content */}
                            <div className="flex-1 overflow-y-auto p-6 space-y-4">
                                {historyItems.length === 0 ? (
                                    <div className="py-20 text-center flex flex-col items-center gap-4">
                                        <div className="h-16 w-16 bg-slate-200 dark:bg-slate-800 rounded-full flex items-center justify-center border border-slate-300 dark:border-slate-700 opacity-20">
                                            <Search className="h-8 w-8" />
                                        </div>
                                        <p className="text-slate-500 font-bold uppercase tracking-widest text-[10px]">No hay registros para este lote</p>
                                    </div>
                                ) : (
                                    historyItems.map((item, idx) => {
                                        const type = item.tipo_paso;
                                        const date = new Date(item.fecha).toLocaleString();
                                        const data = item.datos || {};

                                        return (
                                            <motion.div
                                                initial={{ opacity: 0, x: -10 }}
                                                animate={{ opacity: 1, x: 0 }}
                                                transition={{ delay: idx * 0.05 }}
                                                key={item.id || idx}
                                                className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800/50 rounded-3xl p-5 relative overflow-hidden"
                                            >
                                                <div className="flex items-start justify-between mb-3">
                                                    <div className="flex items-center gap-3">
                                                        <div className={`h-10 w-10 rounded-2xl flex items-center justify-center border ${type === 'INICIO' ? 'bg-[#a38105]/15 border-[#a38105]/30 text-[#d4af37]' :
                                                            type === 'ADICION' ? 'bg-[#CC5200]/15 border-[#CC5200]/30 text-[#CC5200]' :
                                                                type === 'LECTURA_PATRON' ? 'bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400' :
                                                                    'bg-[#a38105]/15 border-[#a38105]/30 text-[#d4af37]'
                                                            }`}>
                                                            {type === 'INICIO' ? <Target className="h-5 w-5" /> :
                                                                type === 'ADICION' ? <Beaker className="h-5 w-5" /> :
                                                                    type === 'LECTURA_PATRON' ? <Search className="h-5 w-5" /> :
                                                                        <Scan className="h-5 w-5" />}
                                                        </div>
                                                        <div>
                                                            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest leading-none mb-1">{type}</p>
                                                            <p className="text-[10px] font-bold text-slate-600">{date}</p>
                                                        </div>
                                                    </div>
                                                    {data.de !== undefined && (
                                                        <div className="px-3 py-1 bg-[#a38105]/20 border border-[#a38105]/30 rounded-full text-[10px] font-black text-[#d4af37]">
                                                            ΔE: {parseFloat(data.de).toFixed(2)}
                                                        </div>
                                                    )}
                                                </div>

                                                <div className="space-y-2">
                                                    {item.descripcion && (
                                                        <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 leading-relaxed mb-3">
                                                            {item.descripcion}
                                                        </p>
                                                    )}
                                                    {type === 'ADICION' && data.suggestions && (
                                                        <div className="space-y-1.5">
                                                            {data.suggestions.map((s: any, i: number) => (
                                                                <div key={i} className="flex items-center justify-between text-[11px] font-bold">
                                                                    <span className="text-slate-700 dark:text-slate-300 flex items-center gap-2">
                                                                        <div className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color || '#fff' }} />
                                                                        {s.code}
                                                                    </span>
                                                                    <span className="text-[#d4af37]">+{s.quantity}g</span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}

                                                    {(type === 'MEDICION' || type === 'LECTURA_PATRON') && (
                                                        <div className="grid grid-cols-3 gap-2 pt-1">
                                                            <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 p-2 rounded-xl text-center">
                                                                <p className="text-[8px] text-slate-500 uppercase font-bold">L*</p>
                                                                <p className="text-xs font-mono font-bold text-[#d4af37]">{parseFloat(data.l).toFixed(2)}</p>
                                                            </div>
                                                            <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 p-2 rounded-xl text-center">
                                                                <p className="text-[8px] text-slate-500 uppercase font-bold">a*</p>
                                                                <p className="text-xs font-mono font-bold text-[#d4af37]">{parseFloat(data.a).toFixed(2)}</p>
                                                            </div>
                                                            <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 p-2 rounded-xl text-center">
                                                                <p className="text-[8px] text-slate-500 uppercase font-bold">b*</p>
                                                                <p className="text-xs font-mono font-bold text-[#d4af37]">{parseFloat(data.b).toFixed(2)}</p>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {type === 'INICIO' && (
                                                        <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium">Búsqueda inicial: ΔE {parseFloat(data.initialDeltaE).toFixed(2)}</p>
                                                    )}
                                                </div>
                                            </motion.div>
                                        );
                                    })
                                )}
                            </div>

                            {/* Footer */}
                            <div className="p-6 flex-shrink-0">
                                <button
                                    onClick={() => setShowHistoryModal(false)}
                                    className="w-full py-4 rounded-3xl bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white font-bold text-xs uppercase tracking-widest border border-slate-300 dark:border-slate-700 active:scale-95 transition-all"
                                >
                                    Cerrar Ventana
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Modal Guardar Fórmula como Personal */}
            <AnimatePresence>
                {showSaveModal && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[110] flex items-center justify-center bg-[#0A0F14]/85 backdrop-blur-sm p-4"
                    >
                        <motion.div
                            initial={{ scale: 0.95, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.95, opacity: 0 }}
                            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#161D24] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
                        >
                            <div className="p-6 border-b border-slate-200 dark:border-slate-800">
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                                    Guardar Nueva Fórmula Personal
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                    {selectedMatch?.source === 'personal'
                                        ? 'Ingresa un nombre diferente al actual para guardar una nueva copia personal.'
                                        : 'La fórmula estándar se guardará como una nueva fórmula personal.'}
                                </p>
                            </div>

                            <div className="p-6 space-y-4">
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                                        Nuevo Nombre de la Fórmula
                                    </label>
                                    <input
                                        type="text"
                                        value={saveFormulaName}
                                        onChange={(e) => {
                                            setSaveFormulaName(e.target.value);
                                            if (saveModalError) setSaveModalError(null);
                                        }}
                                        placeholder="Ej: Rojo Automotriz V2"
                                        className="w-full px-4 py-3 rounded-xl bg-slate-100 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:border-[#CC5200]"
                                    />
                                </div>

                                <div className="relative">
                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                                        Cliente
                                    </label>
                                    <input
                                        type="text"
                                        value={saveClientSearchText}
                                        onChange={(e) => {
                                            setSaveClientSearchText(e.target.value);
                                            setSaveFormulaClientId('');
                                        }}
                                        onFocus={() => {
                                            if (saveClientSuggestions.length > 0) setShowSaveClientDropdown(true);
                                        }}
                                        placeholder="Escribe al menos 3 letras para buscar cliente..."
                                        className="w-full px-4 py-3 rounded-xl bg-slate-100 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:border-[#CC5200]"
                                    />
                                    {showSaveClientDropdown && (
                                        <div className="absolute z-20 mt-1 w-full max-h-48 overflow-y-auto rounded-xl bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 shadow-xl">
                                            {saveClientSuggestions.length > 0 ? (
                                                saveClientSuggestions.map((c) => (
                                                    <button
                                                        key={c.CODIGO}
                                                        type="button"
                                                        onClick={() => {
                                                            setSaveFormulaClientId(String(c.CODIGO));
                                                            setSaveClientSearchText(c.NOMBRE);
                                                            setShowSaveClientDropdown(false);
                                                        }}
                                                        className="w-full text-left px-4 py-2.5 text-sm text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                                                    >
                                                        <span className="font-medium">{c.NOMBRE}</span>
                                                        <span className="ml-2 text-xs text-slate-400">({c.CODIGO})</span>
                                                    </button>
                                                ))
                                            ) : (
                                                <div className="px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                                                    No se encontraron clientes.
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                                        Lote (Opcional)
                                    </label>
                                    <input
                                        type="text"
                                        value={saveFormulaLote}
                                        onChange={(e) => setSaveFormulaLote(e.target.value)}
                                        placeholder="Dejar vacío si no aplica"
                                        className="w-full px-4 py-3 rounded-xl bg-slate-100 dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:border-[#CC5200]"
                                    />
                                </div>

                                {saveModalError && (
                                    <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs font-medium">
                                        {saveModalError}
                                    </div>
                                )}
                            </div>

                            <div className="p-6 pt-0 grid grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    disabled={isSavingFormula}
                                    onClick={() => setShowSaveModal(false)}
                                    className="py-3.5 rounded-2xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs uppercase tracking-widest hover:bg-slate-300 dark:hover:bg-slate-700 transition-all disabled:opacity-50"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    disabled={isSavingFormula}
                                    onClick={handleSaveTechnicalSession}
                                    className="py-3.5 rounded-2xl bg-[#CC5200] text-white font-bold text-xs uppercase tracking-widest shadow-lg shadow-[#CC5200]/30 hover:bg-[#CC5200]/90 transition-all disabled:opacity-50"
                                >
                                    {isSavingFormula ? 'Guardando...' : 'Guardar'}
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Modal Éxito al Guardar Fórmula */}
            <AnimatePresence>
                {showSaveSuccessModal && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={() => setShowSaveSuccessModal(false)}
                        className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0A0F14]/85 backdrop-blur-sm p-4"
                    >
                        <motion.div
                            initial={{ scale: 0.92, opacity: 0, y: 12 }}
                            animate={{ scale: 1, opacity: 1, y: 0 }}
                            exit={{ scale: 0.92, opacity: 0, y: 12 }}
                            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                            onClick={(e) => e.stopPropagation()}
                            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#161D24] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden text-center"
                        >
                            <div className="p-6 pt-8 pb-5 flex flex-col items-center">
                                <div className="w-16 h-16 rounded-2xl bg-[#CC5200]/15 border border-[#CC5200]/30 flex items-center justify-center mb-4 shadow-lg shadow-[#CC5200]/10">
                                    <Check className="w-8 h-8 text-[#CC5200]" strokeWidth={2.75} />
                                </div>
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                                    ¡Fórmula guardada con éxito!
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                                    La fórmula ha sido registrada en tu catálogo personal.
                                </p>
                            </div>

                            <div className="px-6 pb-6">
                                <button
                                    type="button"
                                    onClick={() => setShowSaveSuccessModal(false)}
                                    className="w-full py-3.5 rounded-2xl bg-[#CC5200] text-white font-bold text-xs uppercase tracking-widest shadow-lg shadow-[#CC5200]/30 hover:bg-[#CC5200]/90 transition-all"
                                >
                                    Aceptar
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* EscaneoQC Modal */}
            <AnimatePresence>
                {showEscaneoModal && (
                    <EscaneoQC
                        mode="standard"
                        returnTo="/color-match"
                        onClose={() => setShowEscaneoModal(false)}
                        onConfirm={handleEscaneoConfirm}
                    />
                )}
            </AnimatePresence>
        </div>
    );
}
