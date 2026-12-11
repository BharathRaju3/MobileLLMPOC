import { useNavigation, usePreventRemove } from '@react-navigation/native';
import { useRef } from 'react';
import { Alert } from 'react-native';

/**
 * Ask before leaving a screen with unsaved changes. Call the returned function
 * right before leaving on purpose, after saving or deleting.
 */
export function useDiscardGuard(dirty: boolean): () => void {
  const navigation = useNavigation();
  const done = useRef(false);
  usePreventRemove(dirty, ({ data }) => {
    if (done.current) return navigation.dispatch(data.action);
    Alert.alert('Discard your changes?', 'What you changed here has not been saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });
  return () => {
    done.current = true;
  };
}
