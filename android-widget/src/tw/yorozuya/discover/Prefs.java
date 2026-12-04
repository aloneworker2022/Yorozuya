package tw.yorozuya.discover;

import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;

/** 伺服器網址只跟魅魔萬事屋走，這裡不另外存、也不寫死。 */
final class Prefs {
    private static final Uri SERVER = Uri.parse("content://tw.yorozuya.app.server/url");
    private static final Uri COOKIE = Uri.parse("content://tw.yorozuya.app.server/cookie");

    static String url(Context c) {
        Cursor cur = null;
        try {
            cur = c.getContentResolver().query(SERVER, null, null, null, null);
            if (cur != null && cur.moveToFirst()) {
                String u = cur.getString(0);
                if (u != null) {
                    u = u.trim().replaceAll("/+$", "");
                    if (!u.isEmpty()) return u;
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (cur != null) cur.close();
        }
        return null;
    }

    /** 2026-12-04：魅魔萬事屋（WebView）登入後的 cookie；伺服器有密碼門，送出要帶著。
     *  沒登入、或主 App 太舊（沒有 cookie 這一欄）→ null。 */
    static String cookie(Context c) {
        Cursor cur = null;
        try {
            cur = c.getContentResolver().query(COOKIE, null, null, null, null);
            if (cur != null && cur.moveToFirst()) {
                int i = cur.getColumnIndex("cookie");
                if (i >= 0) {
                    String v = cur.getString(i);
                    if (v != null && !v.trim().isEmpty()) return v.trim();
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (cur != null) cur.close();
        }
        return null;
    }

    static void openMainApp(Context c) {
        Intent launch = c.getPackageManager().getLaunchIntentForPackage("tw.yorozuya.app");
        if (launch == null) return;
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        c.startActivity(launch);
    }
}
