import React, { useEffect } from 'react';
import { useTopBar } from '../layout/TopBarContext';

export interface PageHeaderProps {
  title: string;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, actions }: PageHeaderProps) {
  const { setTitle, setActions } = useTopBar();

  useEffect(() => {
    setTitle(title);
    setActions(actions);
    return () => {
      setTitle('');
      setActions(null);
    };
  }, [title, actions, setTitle, setActions]);

  return null;
}

export default PageHeader;
