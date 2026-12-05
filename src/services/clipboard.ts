import Clipboard from '@react-native-clipboard/clipboard';

export type ClipboardWriteResult = {
  success: boolean;
  textLength: number;
  error?: string;
};

export async function writeAndVerifyClipboard(
  text: string,
): Promise<ClipboardWriteResult> {
  try {
    Clipboard.setString(text);
    const readBack = await Clipboard.getString();
    const success = readBack === text;
    return {
      success,
      textLength: text.length,
      error: success ? undefined : 'CLIPBOARD_VERIFY_MISMATCH',
    };
  } catch (error: any) {
    return {
      success: false,
      textLength: text.length,
      error: error?.message || 'CLIPBOARD_WRITE_FAILED',
    };
  }
}
