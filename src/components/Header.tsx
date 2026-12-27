import { MessageSquare, ShoppingBag, Store, ClipboardList, User } from 'lucide-react';
import type { UserProfile } from '../types';

export type ActiveView = 'restaurants' | 'menu' | 'orders';

interface HeaderProps {
  activeView: ActiveView;
  user: UserProfile | null;
  cartCount: number;
  onNavigate: (view: ActiveView) => void;
  onOpenChat: () => void;
  onOpenCart: () => void;
  onOpenAuth: () => void;
}

export function Header({
  activeView,
  user,
  cartCount,
  onNavigate,
  onOpenChat,
  onOpenCart,
  onOpenAuth,
}: HeaderProps) {
  const firstName = user ? user.name.trim().split(/\s+/)[0] : '';

  return (
    <>
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-surface/95 backdrop-blur border-b border-line">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('restaurants')}
            className="font-serif text-xl font-semibold tracking-tight text-ink hover:text-forest transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-forest"
          >
            Twiggy Genie
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-ink-muted"
          >
            <button
              type="button"
              onClick={() => onNavigate('restaurants')}
              className={`py-1 whitespace-nowrap shrink-0 border-b transition-colors cursor-pointer ${
                activeView === 'restaurants' || activeView === 'menu'
                  ? 'text-ink border-forest'
                  : 'border-transparent hover:text-ink hover:border-line'
              }`}
            >
              Restaurants
            </button>
            <button
              type="button"
              onClick={onOpenChat}
              className="py-1 whitespace-nowrap shrink-0 border-b border-transparent hover:text-ink hover:border-line transition-colors cursor-pointer"
            >
              Genie AI
            </button>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className={`py-1 whitespace-nowrap shrink-0 border-b transition-colors cursor-pointer ${
                activeView === 'orders'
                  ? 'text-ink border-forest'
                  : 'border-transparent hover:text-ink hover:border-line'
              }`}
            >
              Orders
            </button>
            <button
              type="button"
              onClick={onOpenAuth}
              className="py-1 whitespace-nowrap shrink-0 border-b border-transparent hover:text-ink hover:border-line transition-colors cursor-pointer"
            >
              {user ? firstName : 'Sign in'}
            </button>
          </nav>

          {/* Zone 3: Single primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenCart}
              aria-label={`Open bag with ${cartCount} item${cartCount === 1 ? '' : 's'}`}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-forest text-white text-sm font-medium hover:bg-forest-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
            >
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              <span>Bag ({cartCount})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Compact mobile bottom navigation (52px; header 56px + nav 52px = 108px, under 15% of 844px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-[52px] bg-surface border-t border-line grid grid-cols-4"
      >
        <button
          type="button"
          onClick={() => onNavigate('restaurants')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
            activeView === 'restaurants' || activeView === 'menu'
              ? 'text-forest'
              : 'text-ink-muted'
          }`}
        >
          <Store className="w-4 h-4" aria-hidden="true" />
          <span>Explore</span>
        </button>
        <button
          type="button"
          onClick={onOpenChat}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-ink-muted cursor-pointer"
        >
          <MessageSquare className="w-4 h-4" aria-hidden="true" />
          <span>Genie AI</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
            activeView === 'orders' ? 'text-forest' : 'text-ink-muted'
          }`}
        >
          <ClipboardList className="w-4 h-4" aria-hidden="true" />
          <span>Orders</span>
        </button>
        <button
          type="button"
          onClick={onOpenAuth}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-ink-muted cursor-pointer"
        >
          <User className="w-4 h-4" aria-hidden="true" />
          <span>{user ? firstName : 'Account'}</span>
        </button>
      </nav>
    </>
  );
}
