package in.zenemoo.admin;

import android.app.Activity;
import android.content.Context;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.GetCredentialUnsupportedException;
import androidx.credentials.exceptions.NoCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.UUID;

/**
 * Native Android Credential Manager plugin for 1-tap in-app Google Sign-In
 * inside Zenemoo Admin without opening Chrome or triggering the main Zenemoo app.
 */
@CapacitorPlugin(name = "GoogleNativeAuth")
public class GoogleNativeAuthPlugin extends Plugin {

    private static final String TAG = "AdminGoogleNativeAuth";

    private static String sha256Hex(String input) throws NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder(hash.length * 2);
        for (byte b : hash) {
            String h = Integer.toHexString(0xff & b);
            if (h.length() == 1) hex.append('0');
            hex.append(h);
        }
        return hex.toString();
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        String serverClientId = call.getString("serverClientId");
        if (serverClientId == null || serverClientId.trim().isEmpty()) {
            call.reject("Missing serverClientId", "MISSING_CLIENT_ID");
            return;
        }

        Activity activity = getActivity();
        Context context = getContext();
        if (activity == null || context == null) {
            call.reject("Android activity unavailable", "ACTIVITY_UNAVAILABLE");
            return;
        }

        boolean filterByAuthorized = Boolean.TRUE.equals(call.getBoolean("filterByAuthorizedAccounts", false));
        boolean autoSelect = Boolean.TRUE.equals(call.getBoolean("autoSelectEnabled", false));

        final String rawNonce = UUID.randomUUID().toString();
        final String hashedNonce;
        try {
            hashedNonce = sha256Hex(rawNonce);
        } catch (NoSuchAlgorithmException e) {
            call.reject("SHA-256 unavailable", "CRYPTO_ERROR", e);
            return;
        }

        GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(filterByAuthorized)
                .setAutoSelectEnabled(autoSelect)
                .setServerClientId(serverClientId.trim())
                .setNonce(hashedNonce)
                .build();

        GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(googleIdOption)
                .build();

        CredentialManager credentialManager = CredentialManager.create(context);
        credentialManager.getCredentialAsync(
                activity,
                request,
                null,
                ContextCompat.getMainExecutor(context),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(@NonNull GetCredentialResponse result) {
                        Credential credential = result.getCredential();
                        if (credential instanceof CustomCredential
                                && (GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())
                                || GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_SIWG_CREDENTIAL.equals(credential.getType()))) {
                            try {
                                GoogleIdTokenCredential googleCred = GoogleIdTokenCredential.createFrom(credential.getData());
                                JSObject ret = new JSObject();
                                ret.put("idToken", googleCred.getIdToken());
                                ret.put("rawNonce", rawNonce);
                                ret.put("email", googleCred.getId());
                                if (googleCred.getDisplayName() != null) {
                                    ret.put("displayName", googleCred.getDisplayName());
                                }
                                if (googleCred.getProfilePictureUri() != null) {
                                    ret.put("photoUrl", googleCred.getProfilePictureUri().toString());
                                }
                                call.resolve(ret);
                            } catch (Exception e) {
                                Log.e(TAG, "Failed to parse Google ID token", e);
                                call.reject("Invalid Google ID token: " + e.getMessage(), "TOKEN_PARSE_ERROR", e);
                            }
                        } else {
                            call.reject("Unexpected credential type: " + credential.getType(), "UNEXPECTED_CREDENTIAL");
                        }
                    }

                    @Override
                    public void onError(@NonNull GetCredentialException e) {
                        String code = "CREDENTIAL_ERROR";
                        if (e instanceof GetCredentialCancellationException) {
                            code = "USER_CANCELLED";
                        } else if (e instanceof NoCredentialException) {
                            code = "NO_CREDENTIAL";
                        } else if (e instanceof GetCredentialUnsupportedException
                                || e instanceof GetCredentialProviderConfigurationException) {
                            code = "UNSUPPORTED";
                        }
                        Log.w(TAG, "CredentialManager error (" + code + "): " + e.getMessage());
                        call.reject(e.getMessage() != null ? e.getMessage() : "Google sign-in failed", code, e);
                    }
                }
        );
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.resolve();
            return;
        }
        CredentialManager credentialManager = CredentialManager.create(context);
        credentialManager.clearCredentialStateAsync(
                new ClearCredentialStateRequest(),
                null,
                ContextCompat.getMainExecutor(context),
                new CredentialManagerCallback<Void, ClearCredentialException>() {
                    @Override
                    public void onResult(@NonNull Void result) {
                        call.resolve();
                    }

                    @Override
                    public void onError(@NonNull ClearCredentialException e) {
                        Log.w(TAG, "clearCredentialState error: " + e.getMessage());
                        call.resolve();
                    }
                }
        );
    }
}
