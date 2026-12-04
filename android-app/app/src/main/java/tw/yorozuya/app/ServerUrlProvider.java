package tw.yorozuya.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.webkit.CookieManager;

/** 同一把簽名的「發現」小工具來這裡讀伺服器網址。位址只存在主 App。
 *  2026-12-04：伺服器有密碼門後，小工具送出會被擋（401）→ 多一個 content://tw.yorozuya.app.server/cookie，
 *  把 WebView 登入後的 cookie 交給小工具帶著送，不用在小工具再登入一次。整個 provider 只有同簽名的 App 讀得到。 */
public class ServerUrlProvider extends ContentProvider {
    public static final String AUTHORITY = "tw.yorozuya.app.server";

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection,
                        String[] selectionArgs, String sortOrder) {
        String url = Prefs.getServerUrl(getContext());
        if ("/cookie".equals(uri.getPath())) {
            MatrixCursor cursor = new MatrixCursor(new String[]{"cookie"});
            String cookie = null;
            if (url != null && !url.isEmpty()) {
                try {
                    cookie = CookieManager.getInstance().getCookie(url);
                } catch (RuntimeException ignored) {
                    // WebView 還沒裝好／更新中：當作沒登入
                }
            }
            cursor.addRow(new Object[]{cookie == null ? "" : cookie});
            return cursor;
        }
        MatrixCursor cursor = new MatrixCursor(new String[]{"url"});
        cursor.addRow(new Object[]{url == null ? "" : url});
        return cursor;
    }

    @Override
    public String getType(Uri uri) {
        return "vnd.android.cursor.item/vnd.tw.yorozuya.server";
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
