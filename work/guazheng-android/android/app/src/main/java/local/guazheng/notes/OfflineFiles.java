package local.guazheng.notes;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;

@CapacitorPlugin(name = "OfflineFiles")
public class OfflineFiles extends Plugin {
    @PluginMethod
    public void about(PluginCall call) {
        String action = call.getString("action");
        JSObject result = new JSObject();
        if ("version".equals(action)) {
            result.put("value", "Android · " + BuildConfig.VERSION_NAME);
        } else if ("project".equals(action) || "issues".equals(action) || "releases".equals(action)) {
            String url = "https://github.com/ZhongTianyang0915/oligarchy" + ("releases".equals(action) ? "/releases" : "issues".equals(action) ? "/issues/new" : "");
            try {
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (android.content.ActivityNotFoundException ex) {
                call.reject("No browser available");
                return;
            }
        }
        call.resolve(result);
    }

    @PluginMethod
    public void syncAccount(PluginCall call) {
        try {
            android.content.SharedPreferences prefs = getContext().getSharedPreferences("sync-vault", 0);
            String operation = call.getString("operation", "load");
            JSObject result = new JSObject();
            if (operation.equals("clear")) { if (!prefs.edit().clear().commit()) throw new IOException("Cannot clear session"); call.resolve(result); return; }
            java.security.KeyStore store = java.security.KeyStore.getInstance("AndroidKeyStore"); store.load(null);
            String alias = "guazheng-sync-session";
            if (!store.containsAlias(alias)) {
                javax.crypto.KeyGenerator generator = javax.crypto.KeyGenerator.getInstance("AES", "AndroidKeyStore");
                generator.init(new android.security.keystore.KeyGenParameterSpec.Builder(alias, android.security.keystore.KeyProperties.PURPOSE_ENCRYPT | android.security.keystore.KeyProperties.PURPOSE_DECRYPT).setBlockModes("GCM").setEncryptionPaddings("NoPadding").build()); generator.generateKey();
            }
            javax.crypto.SecretKey secret = (javax.crypto.SecretKey) store.getKey(alias, null);
            javax.crypto.Cipher cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
            if (operation.equals("save")) {
                JSObject value = call.getObject("value"); if (value == null) throw new IOException("Missing session");
                cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, secret);
                byte[] encrypted = cipher.doFinal(value.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
                if (!prefs.edit().putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)).putString("session", Base64.encodeToString(encrypted, Base64.NO_WRAP)).commit()) throw new IOException("Cannot save session");
            } else if (operation.equals("load")) {
                String encrypted = prefs.getString("session", null);
                if (encrypted != null) {
                    cipher.init(javax.crypto.Cipher.DECRYPT_MODE, secret, new javax.crypto.spec.GCMParameterSpec(128, Base64.decode(prefs.getString("iv", ""), Base64.DEFAULT)));
                    result.put("value", new JSObject(new String(cipher.doFinal(Base64.decode(encrypted, Base64.DEFAULT)), java.nio.charset.StandardCharsets.UTF_8)));
                }
            } else throw new IOException("Invalid session operation");
            call.resolve(result);
        } catch (Exception error) { call.reject("無法讀寫安全登入資料。", error); }
    }
    @PluginMethod
    public void mirrorAttachment(PluginCall call) {
        try {
            String id = call.getString("id", ""); if (!id.matches("[a-f0-9]{64}")) throw new IOException("Invalid attachment ID");
            File base = getContext().getExternalFilesDir(null); if (base == null) base = getContext().getFilesDir();
            File directory = new File(new File(base, "attachments"), id);
            if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Cannot create attachment directory");
            File file = new File(directory, name(call));
            if (!file.exists()) {
                File temp = new File(directory, ".copy.tmp");
                try (OutputStream output = new FileOutputStream(temp)) { write(call, output); }
                if (!temp.renameTo(file)) throw new IOException("Cannot store attachment");
            }
            call.resolve(new JSObject().put("saved", true));
        } catch (Exception error) { call.reject("無法保存附件副本。", error); }
    }

    private String name(PluginCall call) {
        final String clean = call.getString("name", "guazheng-file").replaceAll("[/\\\\\\p{Cntrl}]", "_");
        return clean.isEmpty() || clean.equals(".") || clean.equals("..") ? "guazheng-file" : clean;
    }

    private String mime(PluginCall call) {
        final String requested = call.getString("mime", "application/octet-stream");
        if (!requested.equals("application/octet-stream")) return requested;
        final String filename = name(call);
        final int dot = filename.lastIndexOf('.');
        final String guessed = dot < 0 ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(
            filename.substring(dot + 1).toLowerCase(Locale.ROOT));
        return guessed == null ? requested : guessed;
    }

    private void write(PluginCall call, OutputStream stream) throws IOException {
        if (stream == null) throw new IOException("Unable to open destination.");
        final String data = call.getString("data");
        if (data == null) throw new IOException("No file content.");
        stream.write(Base64.decode(data, Base64.DEFAULT));
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        final Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE).setType(mime(call))
            .putExtra(Intent.EXTRA_TITLE, name(call));
        startActivityForResult(call, intent, "saveResult");
    }

    @ActivityCallback
    private void saveResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        final Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        try (OutputStream stream = getContext().getContentResolver().openOutputStream(uri, "w")) {
            write(call, stream);
            call.resolve(new JSObject().put("saved", true));
        } catch (IOException | IllegalArgumentException error) {
            call.reject("無法寫入文件。", error);
        }
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        final String filename = name(call);
        if (!filename.matches("(?i).+\\.(pdf|pptx?|docx?|xlsx?|txt|md|csv|rtf|odt|odp|ods|png|jpe?g|gif|webp|bmp)$")) {
            call.reject("請先另存此附件。");
            return;
        }
        try {
            final File directory = new File(getContext().getCacheDir(), "opened");
            if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Unable to create cache directory.");
            final File file = new File(directory, filename);
            try (OutputStream output = new FileOutputStream(file)) { write(call, output); }
            final Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            getActivity().startActivity(Intent.createChooser(new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, mime(call)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null));
            call.resolve(new JSObject().put("saved", true));
        } catch (IOException | RuntimeException error) {
            call.reject("無法開啟附件。可先另存檔案。", error);
        }
    }
}
