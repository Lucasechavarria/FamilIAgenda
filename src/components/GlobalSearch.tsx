import React, { useState, useEffect, useRef, useCallback, useId, useMemo } from 'react';
import {
  Search,
  X,
  Calendar,
  CheckSquare,
  MessageSquare,
  Clock,
  Zap,
  AlertCircle,
} from 'lucide-react';
import { searchService } from '../services/api';
import { UXFeedback } from '../lib/UXInteractions';
import { formatLocalDateTime } from '../lib/dateUtils';
import type { SearchResultItem, SearchResults, SearchResultType } from '../types';

type FilterType = 'all' | SearchResultType;

interface GlobalSearchProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (view: 'calendar' | 'tasks' | 'metrics') => void;
  onOpenChat?: () => void;
  onSelectItem?: (item: SearchResultItem) => void;
}

const TYPE_META: Record<
  SearchResultType,
  { label: string; Icon: React.ElementType; color: string; bgColor: string }
> = {
  event: {
    label: 'Eventos',
    Icon: Calendar,
    color: 'text-cyan-500',
    bgColor: 'bg-cyan-500/15 border-cyan-500/30',
  },
  task: {
    label: 'Tareas',
    Icon: CheckSquare,
    color: 'text-violet-500',
    bgColor: 'bg-violet-500/15 border-violet-500/30',
  },
  chat: {
    label: 'Chat',
    Icon: MessageSquare,
    color: 'text-fuchsia-500',
    bgColor: 'bg-fuchsia-500/15 border-fuchsia-500/30',
  },
};

const SUGGESTED_QUERIES = [
  { text: 'Médico', icon: '🏥' },
  { text: 'Súper', icon: '🛒' },
  { text: 'Escuela', icon: '🏫' },
  { text: 'Cena', icon: '🍽️' },
];

export const GlobalSearch: React.FC<GlobalSearchProps> = ({
  isOpen,
  onClose,
  onNavigate,
  onOpenChat,
  onSelectItem,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const searchId = useId();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  const flatResults = useMemo<SearchResultItem[]>(() => {
    if (!results) return [];
    const all = [...results.events, ...results.tasks, ...results.chat];
    return filter === 'all' ? all : all.filter((r) => r.type === filter);
  }, [results, filter]);

  const runSearch = useCallback(
    async (q: string) => {
      if (q.trim().length < 2) {
        setResults(null);
        setError(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const types =
          filter === 'all'
            ? undefined
            : ([filter === 'chat' ? 'chat' : `${filter}s`] as Array<'events' | 'tasks' | 'chat'>);
        const data = await searchService.search(q.trim(), types, 8);
        setResults(data);
        setActiveIdx(0);
      } catch {
        setError('No se pudo realizar la búsqueda.');
        setResults(null);
      } finally {
        setLoading(false);
      }
    },
    [filter]
  );

  useEffect(() => {
    const timer = setTimeout(() => void runSearch(query), 280);
    return () => clearTimeout(timer);
  }, [query, runSearch]);

  useEffect(() => {
    if (isOpen) {
      UXFeedback.playSound('pop');
      setQuery('');
      setResults(null);
      setError(null);
      setFilter('all');
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const selectResult = (item: SearchResultItem) => {
    UXFeedback.playSound('success');
    onSelectItem?.(item);
    if (item.type === 'event') onNavigate('calendar');
    else if (item.type === 'task') onNavigate('tasks');
    else onOpenChat?.();
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!flatResults.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, flatResults.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = flatResults[activeIdx];
      if (item) selectResult(item);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Búsqueda global"
    >
      <div
        className="fixed inset-0 bg-black/55 backdrop-blur-sm"
        aria-hidden="true"
        onClick={onClose}
      />

      <div className="relative w-full max-w-2xl glass-panel shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-white/10">
          <Search
            className={`w-5 h-5 shrink-0 ${loading ? 'text-primary-500 animate-pulse' : 'text-slate-400'}`}
          />
          <input
            ref={inputRef}
            id={`global-search-${searchId}`}
            type="search"
            autoComplete="off"
            placeholder="Buscar eventos, tareas, mensajes..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            className="flex-1 bg-transparent text-slate-900 dark:text-white placeholder-slate-400 text-base outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Limpiar búsqueda"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 px-4 py-2 border-b border-slate-200/70 dark:border-white/5 overflow-x-auto">
          {(['all', 'event', 'task', 'chat'] as FilterType[]).map((f) => {
            const active = filter === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-primary-500/15 text-primary-600 dark:text-primary-300 border border-primary-500/30'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                {f === 'all' ? 'Todo' : TYPE_META[f].label}
              </button>
            );
          })}
          {results && (
            <span className="ml-auto text-xs text-slate-500 whitespace-nowrap">
              {results.total} resultado{results.total !== 1 ? 's' : ''}
            </span>
          )}
        </div>

        <div className="max-h-[52vh] overflow-y-auto p-2 space-y-1">
          {!query && (
            <div className="py-10 px-4 text-center space-y-4">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-primary-500/10 flex items-center justify-center">
                <Zap className="w-6 h-6 text-primary-500" />
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Encuentra eventos, tareas o mensajes al instante.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTED_QUERIES.map((s) => (
                  <button
                    key={s.text}
                    type="button"
                    onClick={() => setQuery(s.text)}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-primary-500/15 border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-slate-200"
                  >
                    {s.icon} {s.text}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="p-4 flex items-center gap-2 text-red-500 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          {!loading && !error && query.trim().length >= 2 && flatResults.length === 0 && (
            <div className="py-10 text-center text-slate-500 text-sm">
              Sin resultados para "{query}"
            </div>
          )}

          {!loading &&
            flatResults.map((item, idx) => {
              const meta = TYPE_META[item.type];
              const Icon = meta.Icon;
              return (
                <button
                  key={`${item.type}-${item.id}`}
                  type="button"
                  onClick={() => selectResult(item)}
                  className={`w-full flex items-start gap-3 px-3.5 py-2.5 text-left rounded-xl transition-all border ${
                    idx === activeIdx
                      ? `${meta.bgColor} shadow-sm`
                      : 'border-transparent hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${meta.bgColor}`}>
                    <Icon className={`w-4 h-4 ${meta.color}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {item.title}
                    </p>
                    {item.subtitle && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {item.subtitle}
                      </p>
                    )}
                    {item.date && formatLocalDateTime(item.date, {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }) && (
                      <p className="text-[10px] text-slate-400 flex items-center gap-1 mt-1">
                        <Clock className="w-2.5 h-2.5" />
                        {formatLocalDateTime(item.date, {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
        </div>
      </div>
    </div>
  );
};
