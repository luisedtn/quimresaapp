import { useState, useEffect, useRef } from 'react';
import { API_BASE_URL } from '../config';

interface GuardarQCModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveSuccess: (name: string, desc: string, libId: number, colId: number) => Promise<void>;
  initialName?: string;
  initialDesc?: string;
}

interface Libreria {
  id: number;
  nombre: string;
}

interface Coleccion {
  id: number;
  nombre: string;
}

export default function GuardarQCModal({
  isOpen,
  onClose,
  onSaveSuccess,
  initialName = '',
  initialDesc = ''
}: GuardarQCModalProps) {
  const [sessionName, setSessionName] = useState(initialName);
  const [notes, setNotes] = useState(initialDesc);

  const [libraryObj, setLibraryObj] = useState<Libreria | null>(null);
  const [clientSuggestions, setClientSuggestions] = useState<any[]>([]);
  const [isSearchingClients, setIsSearchingClients] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [librarySearch, setLibrarySearch] = useState('');
  const [showLibraryDropdown, setShowLibraryDropdown] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const shouldSearchClientsRef = useRef(false);
  const collectionRef = useRef<HTMLDivElement>(null);
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const [collectionObj, setCollectionObj] = useState<Coleccion | null>(null);
  const [collections, setCollections] = useState<Coleccion[]>([]);

  const [view, setView] = useState<'main' | 'select-collection' | 'add-collection'>('main');
  const [newItemName, setNewItemName] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const userDataStr = localStorage.getItem('userData');
  const userDataObj = userDataStr ? JSON.parse(userDataStr) : null;
  const clientName = userDataObj?.empresa || 'Cliente Default';
  const isSuperUser = Boolean(userDataObj?.issuper || userDataObj?.isSuper);

  const getHeaders = (overrideClientId?: number | null) => {
    const token = localStorage.getItem('token');
    const headers: any = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    };
    const cid = overrideClientId !== undefined ? overrideClientId : (selectedClientId ?? userDataObj?.idcliente);
    if (cid) {
      headers['x-client-id'] = cid.toString();
    }
    return headers;
  };

  const fetchOrCreateLibrary = async (targetName: string = clientName, targetClientId: number | null = null) => {
    console.log('[GuardarQCModal] fetchOrCreateLibrary() iniciado', {
      API_BASE_URL,
      targetName,
      targetClientId,
      userDataObj
    });
    try {
      const headers = getHeaders(targetClientId);
      console.log('[GuardarQCModal] GET /api/librerias headers:', {
        hasToken: !!localStorage.getItem('token'),
        xClientId: headers['x-client-id']
      });
      const res = await fetch(`${API_BASE_URL}/api/librerias`, { headers });
      console.log('[GuardarQCModal] GET /api/librerias status:', res.status, res.ok);
      if (res.ok) {
        const data = await res.json();
        console.log('[GuardarQCModal] Librerías recibidas:', data);
        let clientLib = data.find((l: any) => l.nombre === targetName) || (targetClientId ? data[0] : null);
        console.log('[GuardarQCModal] Coincidencia para targetName:', targetName, '->', clientLib);
        if (clientLib) {
          setLibraryObj(clientLib);
          setLibrarySearch(targetName);
        } else {
          console.log('[GuardarQCModal] No se encontró librería, creando nueva con POST /api/librerias:', targetName);
          // create it automatically if not found
          const resCreate = await fetch(`${API_BASE_URL}/api/librerias`, {
            method: 'POST',
            headers: getHeaders(targetClientId),
            body: JSON.stringify({ nombre: targetName })
          });
          console.log('[GuardarQCModal] POST /api/librerias status:', resCreate.status, resCreate.ok);
          if (resCreate.ok) {
            const newLib = await resCreate.json();
            console.log('[GuardarQCModal] Nueva librería creada:', newLib);
            setLibraryObj(newLib);
            setLibrarySearch(targetName);
          } else {
            const errText = await resCreate.text();
            console.error('[GuardarQCModal] Error al crear librería:', resCreate.status, errText);
          }
        }
      } else {
        const errText = await res.text();
        console.error('[GuardarQCModal] Error al obtener librerías:', res.status, errText);
      }
    } catch (e) {
      console.error('[GuardarQCModal] Excepción en fetchOrCreateLibrary:', e);
    }
  };

  const fetchCollections = async (libId: number) => {
    console.log('[GuardarQCModal] fetchCollections() iniciado para libId:', libId);
    try {
      const res = await fetch(`${API_BASE_URL}/api/librerias/${libId}/colecciones`, { headers: getHeaders() });
      console.log('[GuardarQCModal] GET /api/librerias/' + libId + '/colecciones status:', res.status, res.ok);
      if (res.ok) {
        const data = await res.json();
        console.log('[GuardarQCModal] Colecciones recibidas:', data);
        setCollections(data);
        if (data.length > 0) {
          setCollectionObj(data[0]);
        } else {
          setCollectionObj(null);
        }
      } else {
        const errText = await res.text();
        console.error('[GuardarQCModal] Error al obtener colecciones:', res.status, errText);
      }
    } catch (e) {
      console.error('[GuardarQCModal] Excepción en fetchCollections:', e);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setSessionName(initialName);
      setNotes(initialDesc);
      setErrorMessage('');
      setView('main');
      setNewItemName('');
      setSelectedClientId(null);
      setClientSuggestions([]);
      setShowLibraryDropdown(false);
      shouldSearchClientsRef.current = false;
      fetchOrCreateLibrary();
    }
  }, [isOpen, initialName, initialDesc]);

  useEffect(() => {
    if (!isOpen || !isSuperUser || !shouldSearchClientsRef.current) return;
    const query = librarySearch.trim();
    if (query.length < 3) {
      setClientSuggestions([]);
      setShowLibraryDropdown(false);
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
          setHighlightedIndex(0);
          setShowLibraryDropdown(true);
        }
      } catch (err) {
        console.error('[GuardarQCModal] Error buscando clientes:', err);
      } finally {
        setIsSearchingClients(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [librarySearch, isOpen, isSuperUser]);

  useEffect(() => {
    console.log('[GuardarQCModal] useEffect[libraryObj] ->', libraryObj);
    if (libraryObj) {
      fetchCollections(libraryObj.id);
    } else {
      setCollections([]);
    }
  }, [libraryObj]);

  const handleSave = async () => {
    if (!sessionName.trim()) {
      setErrorMessage('Por favor ingresa un nombre/lote para el control');
      return;
    }
    if (!libraryObj) {
      setErrorMessage('Falta la librería por defecto');
      return;
    }
    if (!collectionObj) {
      setErrorMessage('Por favor selecciona una colección');
      return;
    }

    setIsSaving(true);
    setErrorMessage('');
    try {
      await onSaveSuccess(sessionName.trim(), notes.trim(), libraryObj.id, collectionObj.id);
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Error al guardar');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const renderMainForm = () => (
    <div className="flex flex-col flex-1 p-6">
      <h2 className="text-center text-lg font-bold tracking-wide mb-6 text-slate-900 dark:text-white">Guardar Control de Calidad</h2>

      {errorMessage && (
        <div className="mb-4 text-xs font-semibold text-red-700 dark:text-red-500 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 rounded p-2 text-center">
          {errorMessage}
        </div>
      )}

      <div className="space-y-5 flex-1">
        <div className="relative">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-500 uppercase tracking-widest mb-1">Nombre / Lote *</label>
          <input
            type="text"
            value={sessionName}
            onChange={(e) => setSessionName(e.target.value)}
            onFocus={(e) => e.target.select()}
            className="w-full bg-transparent border-b border-slate-300 dark:border-slate-800 focus:border-blue-500 dark:focus:border-[#d4af37] text-sm py-1.5 px-2 focus:outline-none placeholder-slate-400 dark:placeholder-slate-600 text-slate-900 dark:text-white font-medium"
            placeholder="Nombre o lote de la muestra"
          />
        </div>

        <div className="relative">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-500 uppercase tracking-widest mb-1">Librería (Cliente)</label>
          {isSuperUser ? (
            <form
              className="relative"
              onSubmit={(e) => {
                e.preventDefault();
                if (showLibraryDropdown && clientSuggestions.length > 0) {
                  const client = clientSuggestions[highlightedIndex] ?? clientSuggestions[0];
                  if (client) {
                    const cName = client.NOMBRE || client.nombre || client.empresa || '';
                    const cId = client.id ?? client.IDCLIENTE ?? null;
                    shouldSearchClientsRef.current = false;
                    setSelectedClientId(cId);
                    setLibrarySearch(cName);
                    setClientSuggestions([]);
                    setCollections([]);
                    setCollectionObj(null);
                    setShowLibraryDropdown(false);
                    libraryInputRef.current?.blur();
                    fetchOrCreateLibrary(cName, cId);
                    setTimeout(() => {
                      collectionRef.current?.focus();
                      setView('select-collection');
                    }, 0);
                  }
                }
              }}
            >
              <input
                ref={libraryInputRef}
                type="text"
                enterKeyHint="done"
                value={librarySearch}
                onChange={(e) => {
                  shouldSearchClientsRef.current = true;
                  setLibrarySearch(e.target.value);
                  setShowLibraryDropdown(true);
                }}
                onFocus={(e) => {
                  e.target.select();
                }}
                onKeyDown={(e) => {
                  if (!showLibraryDropdown || clientSuggestions.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlightedIndex((prev) => (prev + 1) % clientSuggestions.length);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlightedIndex((prev) => (prev - 1 + clientSuggestions.length) % clientSuggestions.length);
                  } else if (e.key === 'Enter' || e.keyCode === 13) {
                    e.preventDefault();
                    const client = clientSuggestions[highlightedIndex] ?? clientSuggestions[0];
                    if (client) {
                      const cName = client.NOMBRE || client.nombre || client.empresa || '';
                      const cId = client.id ?? client.IDCLIENTE ?? null;
                      shouldSearchClientsRef.current = false;
                      setSelectedClientId(cId);
                      setLibrarySearch(cName);
                      setClientSuggestions([]);
                      setCollections([]);
                      setCollectionObj(null);
                      setShowLibraryDropdown(false);
                      libraryInputRef.current?.blur();
                      fetchOrCreateLibrary(cName, cId);
                      setTimeout(() => {
                        collectionRef.current?.focus();
                        setView('select-collection');
                      }, 0);
                    }
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setShowLibraryDropdown(false);
                  }
                }}
                className="w-full bg-transparent border-b border-slate-300 dark:border-slate-800 focus:border-blue-500 dark:focus:border-[#d4af37] text-sm py-1.5 px-2 focus:outline-none placeholder-slate-400 dark:placeholder-slate-600 text-slate-900 dark:text-white font-medium"
                placeholder="Buscar cliente (mín. 3 caracteres)..."
              />
              {showLibraryDropdown && librarySearch.trim().length >= 3 && (
                <div className="absolute left-0 right-0 top-full mt-1 z-50 max-h-44 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl">
                  {isSearchingClients ? (
                    <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                      Buscando clientes...
                    </div>
                  ) : clientSuggestions.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                      No se encontraron clientes
                    </div>
                  ) : (
                    clientSuggestions.map((client, idx) => {
                      const cName = client.NOMBRE || client.nombre || client.empresa || '';
                      const cId = client.id ?? client.IDCLIENTE ?? null;
                      return (
                        <div
                          key={cId ?? idx}
                          onClick={() => {
                            shouldSearchClientsRef.current = false;
                            setSelectedClientId(cId);
                            setLibrarySearch(cName);
                            setClientSuggestions([]);
                            setCollections([]);
                            setCollectionObj(null);
                            setShowLibraryDropdown(false);
                            fetchOrCreateLibrary(cName, cId);
                            setTimeout(() => collectionRef.current?.focus(), 0);
                          }}
                          className={`px-3 py-2.5 text-sm cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-between ${
                            idx === highlightedIndex
                              ? 'bg-slate-100 dark:bg-slate-800'
                              : ''
                          } ${
                            selectedClientId === cId
                              ? 'font-semibold text-[#CC5200] dark:text-[#d4af37]'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <span>{cName}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
              <button type="submit" className="hidden" aria-hidden="true" />
            </form>
          ) : (
            <div className="w-full bg-transparent border-b border-slate-300 dark:border-slate-800 text-sm py-1.5 px-2 text-slate-900 dark:text-white font-medium opacity-70">
              {libraryObj ? libraryObj.nombre : clientName}
            </div>
          )}
        </div>

        <div className="relative">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-500 uppercase tracking-widest mb-1">Colección *</label>
          <div
            ref={collectionRef}
            tabIndex={0}
            onClick={() => {
              console.log('[GuardarQCModal] Click en Colección. libraryObj actual:', libraryObj, 'collections:', collections);
              if (!libraryObj) {
                setErrorMessage('Cargando librería...');
              } else {
                setView('select-collection');
              }
            }}
            className="w-full bg-transparent border-b border-slate-300 dark:border-slate-800 focus:border-blue-500 dark:focus:border-[#d4af37] text-sm py-1.5 px-2 focus:outline-none text-slate-900 dark:text-white font-medium cursor-pointer flex justify-between items-center"
          >
            <span className={collectionObj ? "text-slate-900 dark:text-white" : "text-slate-400 dark:text-slate-600"}>
              {collectionObj ? collectionObj.nombre : "Seleccionar colección"}
            </span>
            <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
          </div>
        </div>

        <div className="relative">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-500 uppercase tracking-widest mb-1">Notas</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onFocus={(e) => e.target.select()}
            className="w-full bg-transparent border-b border-slate-300 dark:border-slate-800 focus:border-blue-500 dark:focus:border-[#d4af37] text-sm py-1.5 px-2 focus:outline-none placeholder-slate-400 dark:placeholder-slate-600 text-slate-900 dark:text-white font-medium"
            placeholder="Notas adicionales"
          />
        </div>
      </div>

      <div className="flex border-t border-slate-200 dark:border-slate-800 mt-6 -mx-6 -mb-6 h-[50px]">
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          className="flex-1 flex items-center justify-center text-xs font-bold uppercase tracking-widest bg-[#cc5200] hover:bg-slate-100 dark:hover:bg-slate-900 text-white dark:text-slate-300 transition-colors border-r border-slate-200 dark:border-slate-800"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving || !sessionName.trim() || !libraryObj || !collectionObj}
          className="flex-1 flex items-center justify-center text-xs font-bold uppercase tracking-widest bg-[#1e293b] text-white hover:bg-slate-700 dark:bg-[#d4af37] dark:text-black dark:hover:bg-[#c9a227] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isSaving ? 'Guardando...' : 'OK'}
        </button>
      </div>
    </div>
  );

  const renderSelectionView = (
    title: string,
    label: string,
    items: any[],
    selectedItemId: number | undefined,
    onSelect: (item: any) => void,
    onAddClick: () => void,
    onCancel: () => void,
    addText: string
  ) => (
    <div className="flex flex-col flex-1 p-6">
      <h2 className="text-center text-lg font-bold tracking-wide mb-6 text-slate-900 dark:text-white">{title}</h2>

      <div className="space-y-4 flex-1 overflow-y-auto max-h-[300px]">
        <div className="text-[11px] font-bold text-slate-700 dark:text-slate-500 uppercase tracking-widest mb-2">{label}</div>
        {items.length === 0 ? (
          <div className="text-sm text-slate-500 dark:text-slate-600 pb-2 border-b border-slate-200 dark:border-slate-800">No hay elementos</div>
        ) : (
          items.map((item, idx) => (
            <div
              key={idx}
              onClick={() => onSelect(item)}
              className="flex justify-between items-center py-3 border-b border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/50"
            >
              <span className="text-lg font-medium text-slate-900 dark:text-white">{item.nombre}</span>
              {selectedItemId === item.id && (
                <svg className="w-12 h-12 text-[#CC5200] flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7"></path></svg>
              )}
            </div>
          ))
        )}

      </div>

      <div
        onClick={onAddClick}
        className="pt-4 pb-1 text-sm font-medium text-slate-700 dark:text-white cursor-pointer hover:text-blue-600 dark:hover:text-[#d4af37] transition-colors flex items-center gap-2 border-t border-slate-200 dark:border-slate-800 mt-2"
      >
        <span>+ {addText}</span>
      </div>

      <div className="flex border-t border-slate-200 dark:border-slate-800 mt-6 -mx-6 -mb-6 h-[50px]">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 flex items-center justify-center text-xs font-bold uppercase tracking-widest bg-[#cc5200] hover:bg-slate-100 dark:hover:bg-slate-900 text-white dark:text-slate-300 transition-colors"
        >
          Cancelar
        </button>
      </div>
    </div>
  );

  const renderAddView = (
    title: string,
    label: string,
    onSaveAdd: () => void,
    onCancel: () => void
  ) => (
    <div className="flex flex-col flex-1 p-6">
      <h2 className="text-center text-lg font-bold tracking-wide mb-6 text-slate-900 dark:text-white">{title}</h2>

      <div className="space-y-4 flex-1">
        <div className="relative">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-500 uppercase tracking-widest mb-1">{label} *</label>
          <input
            type="text"
            value={newItemName}
            onChange={(e) => setNewItemName(e.target.value)}
            onFocus={(e) => e.target.select()}
            className="w-full bg-transparent border-b border-slate-300 dark:border-slate-800 focus:border-blue-500 dark:focus:border-[#d4af37] text-sm py-1.5 px-2 focus:outline-none placeholder-slate-400 dark:placeholder-slate-600 text-slate-900 dark:text-white font-medium"
            placeholder={`Nombre de la ${label.toLowerCase()}`}
            autoFocus
          />
        </div>
      </div>

      <div className="flex border-t border-slate-200 dark:border-slate-800 mt-6 -mx-6 -mb-6 h-[50px]">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 flex items-center justify-center text-xs font-bold uppercase tracking-widest bg-[#cc5200] hover:bg-slate-100 dark:hover:bg-slate-900 text-white dark:text-slate-300 transition-colors border-r border-slate-200 dark:border-slate-800"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={onSaveAdd}
          disabled={!newItemName.trim() || isSaving}
          className="flex-1 flex items-center justify-center text-xs font-bold uppercase tracking-widest bg-[#1e293b] text-white hover:bg-slate-700 dark:bg-[#d4af37] dark:text-black dark:hover:bg-[#c9a227] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isSaving ? 'Guardando...' : 'OK'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[60001] flex items-center justify-center  backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-[10px] border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A0F14]/40 backdrop-blur-xl text-slate-900 dark:text-white shadow-2xl overflow-hidden flex flex-col min-h-[280px]">
        {view === 'main' && renderMainForm()}

        {view === 'select-collection' && renderSelectionView(
          'Seleccionar colección',
          'Colección',
          collections,
          collectionObj?.id,
          (item) => { setCollectionObj(item); setView('main'); },
          () => { setView('add-collection'); setNewItemName(''); },
          () => setView('main'),
          'Agregar nueva colección'
        )}

        {view === 'add-collection' && renderAddView(
          'Crear colección',
          'Colección',
          async () => {
            if (newItemName.trim() && libraryObj) {
              setIsSaving(true);
              try {
                const res = await fetch(`${API_BASE_URL}/api/librerias/${libraryObj.id}/colecciones`, {
                  method: 'POST',
                  headers: getHeaders(),
                  body: JSON.stringify({ nombre: newItemName.trim() })
                });
                if (res.ok) {
                  const data = await res.json();
                  setCollections([...collections, data]);
                  setCollectionObj(data);
                  setView('main');
                } else {
                  throw new Error('Error al crear colección');
                }
              } catch (e: any) {
                setErrorMessage(e.message || 'Ocurrió un error');
              } finally {
                setIsSaving(false);
              }
            }
          },
          () => setView('select-collection')
        )}
      </div>
    </div>
  );
}
