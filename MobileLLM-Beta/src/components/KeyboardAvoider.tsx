/**
 * React Native's KeyboardAvoidingView, switched off while the keyboard is
 * hidden: on Android its last measurement could otherwise leave a gap under
 * the message box after the keyboard closes (seen on a POCO F7).
 */
import { useHeaderHeight } from '@react-navigation/elements';
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

const SHOW = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const HIDE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

/** Fills a screen that has a header. */
export default function KeyboardAvoider({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const headerHeight = useHeaderHeight();
  const [shown, setShown] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const subscriptions = [Keyboard.addListener(SHOW, () => setShown(true)), Keyboard.addListener(HIDE, () => setShown(false))];
    return () => subscriptions.forEach((s) => s.remove());
  }, []);
  return (
    <KeyboardAvoidingView
      enabled={shown}
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
      style={{ flex: 1, backgroundColor: theme.background }}>
      {children}
    </KeyboardAvoidingView>
  );
}
