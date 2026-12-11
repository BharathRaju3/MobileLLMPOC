import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { BackHandler } from 'react-native';

/** While `active`, Android's Back does `onBack` (a stable function) instead of leaving the screen. */
export function useBack(active: boolean, onBack: () => void): void {
  useFocusEffect(
    useCallback(() => {
      if (!active) return;
      const listener = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack();
        return true;
      });
      return () => listener.remove();
    }, [active, onBack]),
  );
}
