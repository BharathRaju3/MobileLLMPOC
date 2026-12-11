/**
 * The text of a message, or of a creator's notes: with its formatting, and with
 * its HTML if it has any. HTML is drawn by modules/html-view, where it can't
 * run scripts or reach the internet. Pictures from the internet come when asked for.
 */
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { useState } from 'react';
import { Alert, Linking, Pressable, View, type NativeSyntheticEvent, type ViewProps } from 'react-native';

import { explain } from '@/components/ChatMenu';
import FormattedText from '@/components/FormattedText';
import { ThemedText } from '@/components/themed-text';
import { hasHtml, htmlPage, pictureHosts, simpleTags, withoutTags, type PageColors } from '@/formats/html';

interface HtmlViewProps extends ViewProps {
  html: string;
  pictures: boolean;
  onHeight: (e: NativeSyntheticEvent<{ height: number }>) => void;
  onLink: (e: NativeSyntheticEvent<{ url: string }>) => void;
  /** Android's WebView isn't there, or gave up. */
  onGone: () => void;
}
const HtmlView = requireOptionalNativeModule('HtmlView') ? requireNativeView<HtmlViewProps>('HtmlView') : null;

/** Until the page has been measured. */
const FIRST_HEIGHT = 40;
const MAX_HEIGHT = 12_000;
const MAX_REMEMBERED = 300;

/** What is known about a text while the app runs, so that scrolling back to it doesn't jump or ask again. */
const known = new Map<string, { height: number; pictures: boolean }>();
function remember(text: string, patch: Partial<{ height: number; pictures: boolean }>): void {
  const now = known.get(text) ?? { height: FIRST_HEIGHT, pictures: false };
  known.delete(text);
  known.set(text, { ...now, ...patch });
  if (known.size > MAX_REMEMBERED) known.delete(known.keys().next().value!);
}

function askToOpen(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  Alert.alert('Open this link?', `${url.slice(0, 300)}\n\nIt opens in your browser.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Open', onPress: () => void Linking.openURL(url).catch(explain("Couldn't open the link")) },
  ]);
}

interface Props {
  text: string;
  /** More text is coming. Half a page can't be drawn, so it is words until then. */
  writing?: boolean;
  color: string;
  actionColor: string;
  lineColor: string;
  linkColor: string;
  /** For HTML, which has no width of its own. Leave it out where the parent has one. */
  width?: number;
}

export default function MessageBody({ text, writing = false, linkColor, width, ...colors }: Props) {
  const [broken, setBroken] = useState(false);
  const html = hasHtml(text);
  if (!html || writing || broken || !HtmlView) {
    return <FormattedText text={html ? withoutTags(text) : simpleTags(text)} writing={writing} {...colors} />;
  }
  const page = { text: colors.color, secondary: colors.actionColor, line: colors.lineColor, link: linkColor };
  // Another text is another page.
  return <HtmlBody key={text} text={text} colors={page} width={width} onBroken={() => setBroken(true)} />;
}

function HtmlBody({ text, colors, width, onBroken }: { text: string; colors: PageColors; width?: number; onBroken: () => void }) {
  const [height, setHeight] = useState(() => known.get(text)?.height ?? FIRST_HEIGHT);
  const [pictures, setPictures] = useState(() => known.get(text)?.pictures ?? false);
  const hosts = pictures ? [] : pictureHosts(text);
  const View_ = HtmlView!;
  return (
    <View style={width ? { width, maxWidth: '100%' } : { alignSelf: 'stretch' }}>
      <View_
        html={htmlPage(text, colors, pictures)}
        pictures={pictures}
        style={{ height, width: '100%' }}
        onHeight={({ nativeEvent }) => {
          const next = Math.min(MAX_HEIGHT, Math.ceil(nativeEvent.height));
          remember(text, { height: next });
          setHeight(next);
        }}
        onLink={({ nativeEvent }) => askToOpen(nativeEvent.url)}
        onGone={onBroken}
      />
      {hosts.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show the pictures"
          hitSlop={8}
          style={{ minHeight: 40, justifyContent: 'center' }}
          onPress={() => {
            remember(text, { pictures: true });
            setPictures(true);
          }}>
          <ThemedText type="small" style={{ color: colors.link, textDecorationLine: 'underline' }}>
            Show pictures from {hosts.slice(0, 2).join(' and ')}
            {hosts.length > 2 ? ` and ${hosts.length - 2} more` : ''}. They will see your internet address.
          </ThemedText>
        </Pressable>
      )}
    </View>
  );
}
