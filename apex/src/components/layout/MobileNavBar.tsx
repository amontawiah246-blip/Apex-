import React from 'react';
import {
  Bookmark,
  CandlestickChart,
  Compass,
  Menu,
  Sparkles,
} from 'lucide-react';

export type MobilePrimaryTab = 'watchlist' | 'chart' | 'explore' | 'community' | 'menu';

interface MobileNavBarProps {
  activeTab: MobilePrimaryTab;
  onChangeTab: (tab: MobilePrimaryTab) => void;
}

const ITEMS: {
  id: MobilePrimaryTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'watchlist', label: 'Watchlist', icon: Bookmark },
  { id: 'chart', label: 'Chart', icon: CandlestickChart },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'community', label: 'Ideas', icon: Sparkles },
  { id: 'menu', label: 'Menu', icon: Menu },
];

export const MobileNavBar: React.FC<MobileNavBarProps> = ({ activeTab, onChangeTab }) => {
  return (
    <nav
      data-testid="mobile-nav-bar"
      className="min-[600px]:hidden shrink-0 w-full border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] grid grid-cols-5 items-stretch z-30 select-none"
    >
      {ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChangeTab(item.id)}
            aria-current={active ? 'page' : undefined}
            className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              active
                ? 'text-accent'
                : 'text-ink-2 active:text-ink'
            }`}
          >
            <Icon className="w-[19px] h-[19px]" />
            <span className={`text-[10.5px] leading-none ${active ? 'font-semibold' : 'font-medium'}`}>
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
};
