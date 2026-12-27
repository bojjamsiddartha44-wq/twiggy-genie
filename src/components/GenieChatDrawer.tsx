import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Plus,
  Send,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../api';
import {
  ALLERGEN_LABELS,
  type AllergenKey,
  type ChatMessage,
  type DietaryFilter,
  type MenuItem,
  type OrderRecord,
  type UserProfile,
} from '../types';
import { findAllergenConflicts, formatMoney } from '../utils/dietary';

interface GenieChatDrawerProps {
  isOpen: boolean;
  user?: UserProfile | null;
  userCoords?: { lat: number; lng: number };
  initialPrompt?: string;
  selectedAllergens: AllergenKey[];
  dietaryFilter: DietaryFilter;
  onClose: () => void;
  onClearInitialPrompt: () => void;
  onAddItem: (item: MenuItem) => void;
  onCartMutated: () => void;
  onOrderPlaced: (order: OrderRecord) => void;
}

const SUGGESTION_PROMPTS = [
  'Suggest a Jain dinner in Bengaluru under ₹350',
  'Shellfish-free seafood in Mumbai',
  'Show me mild veg dishes at R001',
  'Check my current bag',
];

function createWelcomeMessage(): ChatMessage {
  return {
    id: 'welcome',
    role: 'assistant',
    timestamp: new Date().toISOString(),
    content:
      'Hi! I am Twiggy Genie. Tell me what you are craving, your budget, or any vegetarian, Jain, and allergen needs—I will search live menus and help build your bag using our MCP ordering tools.',
  };
}

export function GenieChatDrawer({
  isOpen,
  user,
  userCoords,
  initialPrompt,
  selectedAllergens,
  dietaryFilter,
  onClose,
  onClearInitialPrompt,
  onAddItem,
  onCartMutated,
  onOrderPlaced,
}: GenieChatDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([createWelcomeMessage()]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [mcpToolCount, setMcpToolCount] = useState<number>(8);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    api
      .listMcpTools()
      .then((res) => setMcpToolCount(res.tools.length))
      .catch(() => {});

    if (user) {
      api
        .getChatHistory()
        .then((res) => {
          if (res.messages.length > 0) {
            setMessages(
              res.messages.map((m) => ({
                id: m.id,
                role: m.role,
                content: m.content,
                timestamp: m.createdAt,
                suggestedItems: m.suggestedItems,
                toolTraces: m.toolTraces,
              }))
            );
          }
        })
        .catch(() => {});
    }
  }, [isOpen, user]);

  useEffect(() => {
    if (isOpen && initialPrompt) {
      sendMessage(initialPrompt);
      onClearInitialPrompt();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  if (!isOpen) return null;

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const history = messages
        .filter((m) => !m.isError)
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await api.sendChat({
        message: trimmed,
        history,
        activeAllergens: selectedAllergens,
        activeDietary: dietaryFilter,
        userLat: userCoords?.lat,
        userLng: userCoords?.lng,
      });

      const assistantMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        timestamp: new Date().toISOString(),
        suggestedItems: res.suggestedItems,
        toolTraces: res.toolTraces,
        cartUpdated: res.cartUpdated,
        placedOrder: res.placedOrder,
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (res.cartUpdated) {
        onCartMutated();
      }
      if (res.placedOrder) {
        onOrderPlaced(res.placedOrder);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content:
            err instanceof Error
              ? err.message
              : 'Could not reach Genie AI right now.',
          timestamp: new Date().toISOString(),
          isError: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    sendMessage(input);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="genie-chat-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg h-full bg-surface border-l border-line flex flex-col animate-drawer-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-4">
          <div>
            <h2
              id="genie-chat-title"
              className="font-serif text-xl font-semibold text-ink"
            >
              Genie AI Assistant
            </h2>
            <p className="text-xs text-ink-muted">
              Gemini AI · {mcpToolCount} MCP ordering tools active
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {user && messages.some((m) => m.id !== 'welcome') && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await api.clearChatHistory();
                    setMessages([createWelcomeMessage()]);
                  } catch {
                    // Keep local list on transient failure
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs text-ink-muted hover:text-amber-warn hover:bg-canvas transition-colors cursor-pointer"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Genie AI chat"
              className="p-2 rounded-lg text-ink-muted hover:text-ink hover:bg-canvas transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Active context strip */}
        <div className="px-6 py-2.5 bg-canvas border-b border-line text-xs text-ink-muted flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>Active filter:</span>
          <span className="font-medium text-ink capitalize">{dietaryFilter}</span>
          <span aria-hidden="true">·</span>
          <span>Allergens excluded:</span>
          <span className={selectedAllergens.length ? 'font-medium text-amber-warn' : 'font-medium text-ink'}>
            {selectedAllergens.length
              ? selectedAllergens.map((a) => ALLERGEN_LABELS[a]).join(', ')
              : 'None'}
          </span>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[90%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-forest text-white'
                    : msg.isError
                      ? 'bg-amber-soft text-amber-warn border border-amber-warn/30'
                      : 'bg-canvas text-ink border border-line'
                }`}
              >
                {msg.content}
              </div>

              {msg.toolTraces && msg.toolTraces.length > 0 && (
                <div className="mt-2 space-y-1 max-w-[92%]">
                  {msg.toolTraces.map((trace, idx) => (
                    <div
                      key={`${trace.tool}-${idx}`}
                      className="flex items-center gap-1.5 text-[11px] text-ink-muted font-mono"
                    >
                      <Wrench className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {trace.tool}: {trace.summary}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {msg.suggestedItems && msg.suggestedItems.length > 0 && (
                <div className="mt-3 w-full space-y-2">
                  {msg.suggestedItems.map((item) => {
                    const conflicts = findAllergenConflicts(
                      item.allergens,
                      selectedAllergens
                    );
                    return (
                      <div
                        key={item.id}
                        className="p-3 rounded-lg border border-line bg-surface flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink truncate">
                            {item.name}
                          </p>
                          <p className="text-xs text-ink-muted truncate">
                            {item.restaurantName}
                            {item.isJain ? ' · Jain' : item.vegType === 'veg' ? ' · Veg' : item.vegType === 'egg' ? ' · Egg' : ''}
                            {' · '}
                            <span className="font-mono tabular-nums">
                              {formatMoney(item.price)}
                            </span>
                          </p>
                          {conflicts.length > 0 && (
                            <p className="text-[11px] text-amber-warn flex items-center gap-1 mt-0.5">
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              Contains {conflicts.map((a) => ALLERGEN_LABELS[a]).join(', ')}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onAddItem(item)}
                          aria-label={`Add ${item.name} from Genie AI to bag`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-forest text-white text-xs font-medium hover:bg-forest-hover shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          Add
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}

          {sending && (
            <div className="flex items-start">
              <div className="rounded-xl px-4 py-3 text-sm bg-canvas text-ink-muted border border-line">
                Checking menus and allergen rules...
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Prompt chips */}
        {messages.length <= 2 && (
          <div className="px-6 py-2 flex items-center gap-2 overflow-x-auto border-t border-line bg-canvas/50">
            {SUGGESTION_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={sending}
                onClick={() => sendMessage(prompt)}
                className="px-3 py-1.5 rounded-lg border border-line bg-surface text-xs text-ink hover:border-forest hover:text-forest transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="px-6 py-4 border-t border-line bg-surface flex items-center gap-2"
        >
          <label htmlFor="genie-chat-input" className="sr-only">
            Message Twiggy Genie AI
          </label>
          <input
            id="genie-chat-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask for Jain meals, allergen-safe dishes, or order status..."
            className="flex-1 px-3.5 py-2.5 rounded-lg border border-line bg-canvas text-sm text-ink focus:outline-none focus:border-forest"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send message to Genie AI"
            className="p-2.5 rounded-lg bg-forest text-white hover:bg-forest-hover transition-colors cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
