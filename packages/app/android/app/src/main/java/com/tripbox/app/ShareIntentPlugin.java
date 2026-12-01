package com.tripbox.app;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ShareIntent")
public class ShareIntentPlugin extends Plugin {
    private static final String TAG = "ShareIntentPlugin";
    private static final String EVENT_SHARED_IMAGE = "sharedImageReceived";
    private static final int MAX_IMAGE_DIMENSION = 2048;
    private static final int JPEG_QUALITY = 90;

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Object LOCK = new Object();
    private static volatile ShareIntentPlugin activeInstance;
    private static JSObject pendingPayload;

    @Override
    public void load() {
        super.load();
        synchronized (LOCK) {
            activeInstance = this;
        }
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (LOCK) {
            if (activeInstance == this) {
                activeInstance = null;
            }
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void getPendingSharedImage(PluginCall call) {
        JSObject result;
        synchronized (LOCK) {
            result = pendingPayload;
            pendingPayload = null;
        }

        if (result == null) {
            call.resolve(new JSObject());
            return;
        }

        call.resolve(result);
    }

    public static void handleSendImageIntent(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }

        String action = intent.getAction();
        String type = intent.getType();
        if (!Intent.ACTION_SEND.equals(action) || type == null || !type.startsWith("image/")) {
            return;
        }

        Uri imageUri = extractImageUri(intent);
        if (imageUri == null) {
            return;
        }

        final Context appContext = context.getApplicationContext();
        EXECUTOR.execute(() -> {
            JSObject payload = encodeImagePayload(appContext, imageUri);
            if (payload == null) {
                return;
            }

            synchronized (LOCK) {
                ShareIntentPlugin instance = activeInstance;
                if (instance != null && instance.hasListeners(EVENT_SHARED_IMAGE)) {
                    pendingPayload = null;
                    instance.notifyListeners(EVENT_SHARED_IMAGE, payload, false);
                } else {
                    pendingPayload = payload;
                }
            }
        });
    }

    private static Uri extractImageUri(Intent intent) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        }

        @SuppressWarnings("deprecation")
        Uri legacyUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        return legacyUri;
    }

    private static JSObject encodeImagePayload(Context context, Uri imageUri) {
        ContentResolver resolver = context.getContentResolver();
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;

        try (InputStream boundsStream = resolver.openInputStream(imageUri)) {
            if (boundsStream == null) {
                return null;
            }
            BitmapFactory.decodeStream(boundsStream, null, bounds);
        } catch (Exception e) {
            Log.w(TAG, "Failed to inspect shared image bounds", e);
            return null;
        }

        int inSampleSize = 1;
        while (
            (bounds.outWidth / inSampleSize) > MAX_IMAGE_DIMENSION
                || (bounds.outHeight / inSampleSize) > MAX_IMAGE_DIMENSION
        ) {
            inSampleSize *= 2;
        }

        BitmapFactory.Options decodeOptions = new BitmapFactory.Options();
        decodeOptions.inSampleSize = inSampleSize;

        Bitmap bitmap;
        try (InputStream imageStream = resolver.openInputStream(imageUri)) {
            if (imageStream == null) {
                return null;
            }
            bitmap = BitmapFactory.decodeStream(imageStream, null, decodeOptions);
        } catch (Exception e) {
            Log.w(TAG, "Failed to decode shared image stream", e);
            return null;
        }

        if (bitmap == null) {
            return null;
        }

        Bitmap scaledBitmap = scaleDownIfNeeded(bitmap);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try {
            scaledBitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, output);
        } finally {
            if (scaledBitmap != bitmap) {
                scaledBitmap.recycle();
            }
            bitmap.recycle();
        }

        String base64 = Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP);
        JSObject payload = new JSObject();
        payload.put("base64", base64);
        payload.put("mimeType", "image/jpeg");
        payload.put("fileName", "shared-ticket.jpg");
        return payload;
    }

    private static Bitmap scaleDownIfNeeded(Bitmap bitmap) {
        int width = bitmap.getWidth();
        int height = bitmap.getHeight();
        int longest = Math.max(width, height);
        if (longest <= MAX_IMAGE_DIMENSION) {
            return bitmap;
        }

        float ratio = (float) MAX_IMAGE_DIMENSION / (float) longest;
        int targetWidth = Math.max(1, Math.round(width * ratio));
        int targetHeight = Math.max(1, Math.round(height * ratio));
        return Bitmap.createScaledBitmap(bitmap, targetWidth, targetHeight, true);
    }
}
