package tw.yorozuya.discover;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

final class DiscoverClient {
    static final class Result {
        final String error;
        final int gold;
        final boolean needLogin;   // 伺服器要登入（沒 cookie／cookie 過期）→ 打開萬事屋讓使用者登入
        Result(String error, int gold) { this(error, gold, false); }
        Result(String error, int gold, boolean needLogin) { this.error = error; this.gold = gold; this.needLogin = needLogin; }
    }

    static Result post(String baseUrl, String text, String cookie) throws Exception {
        String body = "{\"text\":\"" + json(text) + "\"}";
        URL url = new URL(baseUrl + "/api/quests/discover");
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        try {
            c.setRequestMethod("POST");
            c.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            if (cookie != null) c.setRequestProperty("Cookie", cookie);   // 2026-12-04：密碼門
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setDoOutput(true);
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(bytes.length);
            OutputStream os = c.getOutputStream();
            os.write(bytes);
            os.close();
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            String resp = read(in);
            if (code >= 200 && code < 300) {
                int gold = 0;
                try { gold = new JSONObject(resp).optInt("gold", 0); } catch (Exception ignored) { }
                return new Result(null, gold);
            }
            String auth = c.getHeaderField("X-Yorozuya-Auth");
            if ("locked".equals(auth)) return new Result("這支手機的 IP 被鎖了（密碼錯太多次）", 0);
            if (auth != null) return new Result("要先在魅魔萬事屋登入", 0, true);
            if (resp.contains("請輸入內容") || resp.contains("請輸入待辦")) return new Result("請先打字", 0);
            return new Result("伺服器 " + code, 0);
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[1024];
        int n;
        while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
        in.close();
        return out.toString("UTF-8");
    }

    private static String json(String s) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            switch (ch) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (ch < 32) b.append(String.format("\\u%04x", (int) ch));
                    else b.append(ch);
            }
        }
        return b.toString();
    }
}
