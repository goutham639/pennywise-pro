import React, { createContext, useContext, useState, ReactNode } from 'react';

interface TopBarContextType {
  title: string;
  setTitle: (title: string) => void;
  actions: ReactNode;
  setActions: (actions: ReactNode) => void;
}

const TopBarContext = createContext<TopBarContextType>({
  title: '',
  setTitle: () => {},
  actions: null,
  setActions: () => {},
});

export function TopBarProvider({ children }: { children: ReactNode }) {
  const [title, setTitle] = useState('');
  const [actions, setActions] = useState<ReactNode>(null);

  return (
    <TopBarContext.Provider value={{ title, setTitle, actions, setActions }}>
      {children}
    </TopBarContext.Provider>
  );
}

export function useTopBar() {
  return useContext(TopBarContext);
}

export function PageActionsSlot({ className = '' }: { className?: string }) {
  const { actions } = useTopBar();
  if (!actions) return null;
  return <div className={`flex items-center gap-2 ${className}`}>{actions}</div>;
}
