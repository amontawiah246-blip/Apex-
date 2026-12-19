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
    <nav className="glass relative min-[600px]:hidden shrink-0 mx-2.5 mt-1.5 mb-[max(0.5rem,env(safe-area-inset-bottom))] h-[58px] rounded-full p-1 grid grid-cols-5 items-stretch z-30 select-none">
      {ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChangeTab(item.id)}
            aria-current={active ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-full transition-colors ${
              active
                ? 'text-accent bg-fill'
                : 'text-ink-2 active:text-ink'
            }`}
          >
            <Icon className="w-5 h-5" />
            <span className="text-[10.5px] font-semibold leading-none">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
