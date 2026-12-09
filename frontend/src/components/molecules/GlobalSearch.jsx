import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Droplets, Gauge, PackagePlus } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useDebounce } from '../../hooks/useDebounce';
import { formatQty, formatTime, getStatusBadgeVariant } from '../../utils/format';
import { Badge, Icon, Skeleton, Text } from '../atoms';
import { SearchInput } from './SearchInput';

/**
 * GlobalSearch Molecule (LubeFlow)
 * Debounced 350ms search across Issues, Transfers, Goods Receipts & Flowmeters.
 */
export function GlobalSearch({ onSelectResult, className }) {
  const { hasPermission } = useAuth();
  const [query, setQuery] = useState('');
  const debounced = useDebounce(query.trim(), 350);

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState({ issues: [], transfers: [], receipts: [], flowmeters: [] });

  const containerRef = useRef(null);
  const reqIdRef = useRef(0);

  const canIssue = hasPermission('issue:view');
  const canTransfer = hasPermission('transfer:view');
  const canReceiving = hasPermission('receiving:view');

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  useEffect(() => {
    if (debounced.length < 2) {
      setResults({ issues: [], transfers: [], receipts: [], flowmeters: [] });
      setLoading(false);
      return;
    }

    const reqId = ++reqIdRef.current;
    setLoading(true);

    const calls = [
      canIssue
        ? apiRequest('/issues', { params: { search: debounced, page_size: 4 } }).catch(() => ({ items: [] }))
        : Promise.resolve({ items: [] }),
      canTransfer
        ? apiRequest('/transfers', { params: { search: debounced, page_size: 4 } }).catch(() => ({ items: [] }))
        : Promise.resolve({ items: [] }),
      canReceiving
        ? apiRequest('/receiving', { params: { search: debounced, page_size: 4 } }).catch(() => ({ items: [] }))
        : Promise.resolve({ items: [] }),
      apiRequest('/masters/flowmeters', { params: { search: debounced, page_size: 4 } }).catch(() => ({ items: [] })),
    ];

    Promise.all(calls).then(([iss, trf, gr, fm]) => {
      if (reqId !== reqIdRef.current) return;
      setResults({
        issues: iss.items || [],
        transfers: trf.items || [],
        receipts: gr.items || [],
        flowmeters: fm.items || [],
      });
      setLoading(false);
    });
  }, [debounced, canIssue, canTransfer, canReceiving]);

  const totalHits =
    results.issues.length +
    results.transfers.length +
    results.receipts.length +
    results.flowmeters.length;

  const handlePick = (targetTab, searchTerm) => {
    setOpen(false);
    setQuery('');
    onSelectResult?.(targetTab, searchTerm);
  };

  return (
    <div ref={containerRef} className={`relative w-full max-w-[380px] min-w-0 ${className || ''}`}>
      <SearchInput
        value={query}
        onChange={(val) => {
          setQuery(val);
          setOpen(val.trim().length > 0);
        }}
        onFocus={() => query.trim().length > 0 && setOpen(true)}
        placeholder="Search ISS / TRF / GR number, Unit (DT-101), Flowmeter..."
        className="w-full h-[38px]"
      />

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 bg-surface shadow-lg max-h-[420px] overflow-y-auto scrollbar-compact">
          {query.trim().length < 2 ? (
            <div className="p-4 text-[12px] text-ink-muted">
              Type at least 2 characters to search Issues, Transfers, Goods Receipts, or Flowmeters.
            </div>
          ) : loading ? (
            <div className="p-4 flex flex-col gap-2.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : totalHits === 0 ? (
            <div className="p-4 text-[14px] text-ink-muted text-center">
              No results found for &quot;{debounced}&quot;.
            </div>
          ) : (
            <div className="flex flex-col py-1">
              {results.issues.length > 0 && (
                <div>
                  <div className="px-3.5 py-1.5 bg-canvas text-[12px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
                    <Icon as={Droplets} size={13} className="text-sky" />
                    <span>Flowmeter Issues</span>
                  </div>
                  {results.issues.map((i) => (
                    <button
                      key={i.id}
                      type="button"
                      onClick={() => handlePick('issues', i.issue_number)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-sky-tint cursor-pointer"
                    >
                      <div className="min-w-0">
                        <Text as="div" size="md" weight="bold" tone="primary" className="truncate">
                          {i.issue_number} — {i.equipment_code} ({i.compartment})
                        </Text>
                        <Text as="div" size="sm" tone="muted">
                          {i.issue_date} {formatTime(i.issue_time)} &bull; {i.product_code} &bull; {formatQty(i.quantity, i.uom)}
                        </Text>
                      </div>
                      <Badge variant={getStatusBadgeVariant(i.status)}>{i.status}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {results.transfers.length > 0 && (
                <div>
                  <div className="px-3.5 py-1.5 bg-canvas text-[12px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
                    <Icon as={ArrowLeftRight} size={13} className="text-brand" />
                    <span>Inter-Storage Transfers</span>
                  </div>
                  {results.transfers.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handlePick('transfers', t.transfer_number)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-sky-tint cursor-pointer"
                    >
                      <div className="min-w-0">
                        <Text as="div" size="md" weight="bold" tone="primary" className="truncate">
                          {t.transfer_number} &bull; {t.source_storage_code} -&gt; {t.destination_storage_code}
                        </Text>
                        <Text as="div" size="sm" tone="muted">
                          {t.transfer_date} {formatTime(t.transfer_time)} &bull; {t.product_code} &bull; {formatQty(t.quantity, t.uom)}
                        </Text>
                      </div>
                      <Badge variant={getStatusBadgeVariant(t.status)}>{t.status}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {results.receipts.length > 0 && (
                <div>
                  <div className="px-3.5 py-1.5 bg-canvas text-[12px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
                    <Icon as={PackagePlus} size={13} className="text-brand" />
                    <span>Warehouse Receiving (GR)</span>
                  </div>
                  {results.receipts.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handlePick('receiving', g.receipt_number)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-sky-tint cursor-pointer"
                    >
                      <div className="min-w-0">
                        <Text as="div" size="md" weight="bold" tone="primary" className="truncate">
                          {g.receipt_number} &bull; PO {g.po_number}
                        </Text>
                        <Text as="div" size="sm" tone="muted">
                          {g.receipt_date} {formatTime(g.receipt_time)} &bull; {g.product_code} &bull; {formatQty(g.quantity, g.uom)}
                        </Text>
                      </div>
                      <Badge variant={getStatusBadgeVariant(g.status)}>{g.status}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {results.flowmeters.length > 0 && (
                <div>
                  <div className="px-3.5 py-1.5 bg-canvas text-[12px] font-bold uppercase text-ink-muted flex items-center gap-1.5">
                    <Icon as={Gauge} size={13} className="text-sky" />
                    <span>Flowmeter / Nozzle</span>
                  </div>
                  {results.flowmeters.map((fm) => (
                    <button
                      key={fm.id}
                      type="button"
                      onClick={() => handlePick('inventory', fm.code)}
                      className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-sky-tint cursor-pointer"
                    >
                      <div className="min-w-0">
                        <Text as="div" size="md" weight="bold" tone="primary" className="truncate">
                          {fm.code} — {fm.storage_code}
                        </Text>
                        <Text as="div" size="sm" tone="muted">
                          {fm.product_name} &bull; Reading: {fm.current_reading}
                        </Text>
                      </div>
                      <Badge variant="sky">{fm.uom}</Badge>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
