import { useState } from 'react';
import type { IconName } from '../components/Icon';

export function useToast() {
  const [message, setMessage] = useState<string | null>(null);
  const [icon, setIcon] = useState<IconName>('check_circle');

  const show = (msg: string) => {
    setIcon('check_circle');
    setMessage(msg);
  };

  const showError = (msg: string) => {
    setIcon('error');
    setMessage(msg);
  };

  const dismiss = () => setMessage(null);

  return { message, icon, show, showError, dismiss };
}
