package app.solless.tempest;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognition;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModel;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModelIdentifier;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizer;
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizerOptions;
import com.google.mlkit.vision.digitalink.recognition.Ink;
import com.google.mlkit.vision.digitalink.recognition.RecognitionContext;
import com.google.mlkit.vision.digitalink.common.RecognitionResult;
import com.google.mlkit.vision.digitalink.recognition.WritingArea;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.TimeUnit;

/* Handwriting to words with ML Kit, on this device. Its language file (about 20 MB) is downloaded once,
   when the user says so. ML Kit tells Google how it's used (kind of device, speed, errors), but not what
   is written: https://developers.google.com/ml-kit/android-data-disclosure. Never called on the main thread. */
class Read {
    /* what the page asks (see web/read.js): {what: state, get or read, lang, lines}. The answer is JSON. */
    static String answer(String ask) {
        try {
            JSONObject a = new JSONObject(ask);
            DigitalInkRecognitionModel m = model(a.optString("lang"));
            RemoteModelManager all = RemoteModelManager.getInstance();
            String what = a.getString("what");
            if (what.equals("state")) return new JSONObject().put("how", "mlkit").put("size", 20000000)
                .put("state", Tasks.await(all.isModelDownloaded(m), 20, TimeUnit.SECONDS) ? "ready" : "get").toString();
            if (what.equals("get")) {
                Tasks.await(all.download(m, new DownloadConditions.Builder().build()), 15, TimeUnit.MINUTES);
                return "true";
            }
            return lines(m, a.getJSONArray("lines")).toString();
        } catch (Throwable e) { // also when Google's part is missing something on this device: Tempest itself goes on
            android.util.Log.w(Main.TAG, e);
            try { return new JSONObject().put("error", String.valueOf(e.getMessage())).toString(); } catch (Exception x) { return "null"; }
        }
    }

    static DigitalInkRecognitionModel model(String lang) throws Exception {
        DigitalInkRecognitionModelIdentifier id = null;
        for (String l : new String[]{lang, lang.split("-")[0], "en-US"}) {
            try { id = DigitalInkRecognitionModelIdentifier.fromLanguageTag(l); } catch (Exception ignored) { }
            if (id != null) break;
        }
        return DigitalInkRecognitionModel.builder(id).build();
    }

    static JSONArray lines(DigitalInkRecognitionModel m, JSONArray lines) throws Exception {
        JSONArray out = new JSONArray();
        DigitalInkRecognizer r = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(m).build());
        try {
            for (int i = 0; i < lines.length(); i++) {
                JSONArray l = lines.getJSONArray(i);
                Ink.Builder ink = Ink.builder();
                float left = 1e9f, top = 1e9f, right = -1e9f, bottom = -1e9f;
                for (int j = 0; j < l.length(); j++) {
                    JSONArray s = l.getJSONArray(j);
                    Ink.Stroke.Builder b = Ink.Stroke.builder();
                    for (int k = 0; k + 2 < s.length(); k += 3) { // x, y, time; -1 is a time that isn't known
                        float x = (float) s.getDouble(k), y = (float) s.getDouble(k + 1);
                        long t = s.getLong(k + 2);
                        b.addPoint(t < 0 ? Ink.Point.create(x, y) : Ink.Point.create(x, y, t));
                        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
                    }
                    ink.addStroke(b.build());
                }
                // the line before isn't given as context: notes aren't one long sentence, and it read them worse
                RecognitionContext c = RecognitionContext.builder().setPreContext("")
                    .setWritingArea(new WritingArea(Math.max(1, right - left), Math.max(1, bottom - top))).build();
                RecognitionResult got = Tasks.await(r.recognize(ink.build(), c), 60, TimeUnit.SECONDS);
                out.put(got.getCandidates().isEmpty() ? "" : got.getCandidates().get(0).getText());
            }
        } finally { r.close(); }
        return out;
    }
}
