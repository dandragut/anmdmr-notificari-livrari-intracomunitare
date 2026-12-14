package ro.anm.medicamente.notificari_livrari_intracomunitare;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.io.BufferedWriter;
import java.io.IOException;
import java.io.PrintStream;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;

public class Main {

    static final String PAGE_URL = "https://www.anm.ro/medicamente-de-uz-uman/notificari-livrari-intracomunitare/";
    // Relative to the data module directory (the working directory of `gradlew :data:run`)
    static final String PDF_DIR = "src/main/resources/pdf";
    static final String JSON_DIR = "../web/src/json";

    public record Notification(String link, String description) {
    }

    public static void main(String[] args) throws IOException, InterruptedException {
        PrintStream out = new PrintStream(System.out, true, StandardCharsets.UTF_8);
        String html = download(PAGE_URL);
        List<Notification> notifications = parse(html, PAGE_URL);
        for (Notification n : notifications) {
            out.println("Description: " + n.description());
            out.println("Link:        " + n.link());
            out.println();
        }
        if (notifications.isEmpty()) {
            return;
        }

        String pdfUrl = notifications.get(0).link();
        Path pdfDir = Path.of(args.length > 0 ? args[0] : PDF_DIR);
        Path jsonDir = Path.of(args.length > 1 ? args[1] : JSON_DIR);
        Files.createDirectories(pdfDir);
        Files.createDirectories(jsonDir);

        Path pdfFile = pdfDir.resolve(fileName(pdfUrl));
        byte[] pdf;
        if (Files.isRegularFile(pdfFile) && Files.size(pdfFile) > 0) {
            out.println("Using cached " + pdfFile.toAbsolutePath());
            pdf = Files.readAllBytes(pdfFile);
        } else {
            out.println("Downloading " + pdfUrl);
            pdf = downloadBytes(pdfUrl);
            // Write to a temp file first so an interrupted download is never mistaken for a cached file
            Path tmp = pdfFile.resolveSibling(pdfFile.getFileName() + ".part");
            Files.write(tmp, pdf);
            Files.move(tmp, pdfFile, StandardCopyOption.REPLACE_EXISTING);
            out.println("Saved " + pdfFile.toAbsolutePath());
        }
        out.printf("%,d bytes, parsing...%n", pdf.length);

        PdfTableParser.Result result = PdfTableParser.parse(pdf);
        Path jsonFile = jsonDir.resolve(fileName(pdfUrl).replaceFirst("(?i)\\.pdf$", "") + ".json");
        writeJson(jsonFile, result.rows());
        out.printf("Wrote %,d rows to %s%n", result.rows().size(), jsonFile.toAbsolutePath());

        out.printf("%,d parsing problems%n", result.errors().size());
        result.errors().forEach(e -> System.err.println("ERROR: " + e));
    }

    // A JSON array with one row per line, each row an array of unnamed values in this order:
    // name, dci, pharmaceuticalForm, packageSize, lot, notifiedQuantity, notificationDate
    static void writeJson(Path file, List<DeliveryNotification> rows) throws IOException {
        ObjectMapper mapper = new ObjectMapper();
        try (BufferedWriter w = Files.newBufferedWriter(file, StandardCharsets.UTF_8)) {
            w.write("[\n");
            for (int i = 0; i < rows.size(); i++) {
                DeliveryNotification r = rows.get(i);
                w.write(mapper.writeValueAsString(new String[] {
                        r.name(), r.dci(), r.pharmaceuticalForm(), r.packageSize(),
                        r.lot(), r.notifiedQuantity(), r.notificationDate()}));
                w.write(i < rows.size() - 1 ? ",\n" : "\n");
            }
            w.write("]\n");
        }
    }

    static String fileName(String url) {
        return URLDecoder.decode(url.substring(url.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
    }

    static byte[] downloadBytes(String url) throws IOException, InterruptedException {
        HttpClient client = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).build();
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .header("User-Agent", "Mozilla/5.0")
                .GET()
                .build();
        HttpResponse<byte[]> response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
        if (response.statusCode() != 200) {
            throw new IOException("HTTP " + response.statusCode() + " for " + url);
        }
        return response.body();
    }

    static String download(String url) throws IOException, InterruptedException {
        HttpClient client = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).build();
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .header("User-Agent", "Mozilla/5.0")
                .GET()
                .build();
        HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (response.statusCode() != 200) {
            throw new IOException("HTTP " + response.statusCode() + " for " + url);
        }
        return response.body();
    }

    static List<Notification> parse(String html, String baseUrl) {
        Document doc = Jsoup.parse(html, baseUrl);
        List<Notification> result = new ArrayList<>();
        for (Element a : doc.select(".entry-content p > a[href$=.pdf]")) {
            // The description is the paragraph text preceding the link
            String description = a.parent().ownText().strip();
            result.add(new Notification(a.absUrl("href").replace(" ", "%20"), description));
        }
        return result;
    }
}
