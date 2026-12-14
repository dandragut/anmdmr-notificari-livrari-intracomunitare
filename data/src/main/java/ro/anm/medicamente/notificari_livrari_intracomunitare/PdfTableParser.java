package ro.anm.medicamente.notificari_livrari_intracomunitare;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.pdfbox.text.TextPosition;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Parses the notifications table. The PDF has no real table structure, so characters are grouped into lines
 * by their y position and into columns by their x position. Cells are bottom aligned: a row's text ends on
 * the line that also contains the Cantitate / Data values, so earlier lines belong to the next such line.
 */
public class PdfTableParser {

    // Left edges of the columns (PDF points), taken from the header row of the first page
    private static final double[] COLUMN_STARTS = {0, 140, 230, 316, 440, 474, 515};
    private static final String[] COLUMN_NAMES = {
            "Denumire comerciala", "DCI", "Forma farmaceutica", "Marime de ambalaj", "Lot",
            "Cantitate notificata", "Data notificarii"};
    private static final int ANCHOR_COLUMN = 5;
    private static final int LOT_COLUMN = 4;
    private static final double LINE_TOLERANCE = 2.0;
    private static final Pattern DATE = Pattern.compile("\\d{2}\\.\\d{2}\\.\\d{4}");
    private static final Pattern QUANTITY = Pattern.compile("\\d+");

    public record Result(List<DeliveryNotification> rows, List<String> errors) {
    }

    private record Chunk(double x, double y, String text) {
    }

    public static Result parse(byte[] pdf) throws IOException {
        List<DeliveryNotification> rows = new ArrayList<>();
        List<String> errors = new ArrayList<>();
        try (PDDocument doc = Loader.loadPDF(pdf)) {
            new Collector(rows, errors).getText(doc);
        }
        return new Result(rows, errors);
    }

    private static class Collector extends PDFTextStripper {
        private final List<DeliveryNotification> rows;
        private final List<String> errors;
        private final List<Chunk> pageChars = new ArrayList<>();
        private List<String[]> pending = new ArrayList<>();
        private boolean headerSeen;
        private int rowNumber;

        Collector(List<DeliveryNotification> rows, List<String> errors) throws IOException {
            this.rows = rows;
            this.errors = errors;
        }

        @Override
        protected void processTextPosition(TextPosition t) {
            pageChars.add(new Chunk(t.getXDirAdj(), t.getYDirAdj(), t.getUnicode()));
        }

        @Override
        protected void endPage(org.apache.pdfbox.pdmodel.PDPage page) {
            processPage(getCurrentPageNo());
            pageChars.clear();
        }

        @Override
        public void endDocument(PDDocument document) {
            if (!pending.isEmpty()) {
                errors.add("Trailing text without Lot/Cantitate/Data values: " + String.join(" | ", pending.get(0)));
            }
        }

        private void processPage(int pageNo) {
            pageChars.sort(Comparator.comparingDouble(Chunk::y).thenComparingDouble(Chunk::x));
            List<List<Chunk>> lines = new ArrayList<>();
            List<Chunk> current = null;
            double lineY = 0;
            for (Chunk c : pageChars) {
                if (current == null || c.y() - lineY > LINE_TOLERANCE) {
                    current = new ArrayList<>();
                    lines.add(current);
                    lineY = c.y();
                }
                current.add(c);
            }
            for (List<Chunk> line : lines) {
                String[] cells = toCells(line);
                if (!headerSeen) {
                    // Everything up to the header line containing "Lot" is the table header
                    headerSeen = "Lot".equals(cells[LOT_COLUMN]);
                    continue;
                }
                pending.add(cells);
                if (hasAnchorText(cells)) {
                    emitRow(pageNo);
                }
            }
        }

        private static String[] toCells(List<Chunk> line) {
            line.sort(Comparator.comparingDouble(Chunk::x));
            StringBuilder[] sb = new StringBuilder[COLUMN_STARTS.length];
            for (int i = 0; i < sb.length; i++) {
                sb[i] = new StringBuilder();
            }
            for (Chunk c : line) {
                int col = 0;
                while (col + 1 < COLUMN_STARTS.length && c.x() >= COLUMN_STARTS[col + 1]) {
                    col++;
                }
                sb[col].append(c.text());
            }
            String[] cells = new String[sb.length];
            for (int i = 0; i < sb.length; i++) {
                cells[i] = sb[i].toString().replaceAll("\\s+", " ").strip();
            }
            return cells;
        }

        private static boolean hasAnchorText(String[] cells) {
            for (int i = ANCHOR_COLUMN; i < cells.length; i++) {
                if (!cells[i].isEmpty()) {
                    return true;
                }
            }
            return false;
        }

        private void emitRow(int pageNo) {
            String[] values = new String[COLUMN_STARTS.length];
            for (int col = 0; col < values.length; col++) {
                StringBuilder sb = new StringBuilder();
                for (String[] line : pending) {
                    if (!line[col].isEmpty()) {
                        if (sb.length() > 0 && col != LOT_COLUMN) {
                            sb.append(' ');
                        }
                        sb.append(line[col]);
                    }
                }
                values[col] = sb.toString();
            }
            pending = new ArrayList<>();
            rowNumber++;

            for (int col = 0; col < values.length; col++) {
                if (values[col].isEmpty()) {
                    errors.add("Row %d (page %d): empty '%s' [%s]"
                            .formatted(rowNumber, pageNo, COLUMN_NAMES[col], String.join(" | ", values)));
                }
            }
            if (!values[5].isEmpty() && !QUANTITY.matcher(values[5]).matches()) {
                errors.add("Row %d (page %d): unexpected quantity '%s'".formatted(rowNumber, pageNo, values[5]));
            }
            if (!values[6].isEmpty() && !DATE.matcher(values[6]).matches()) {
                errors.add("Row %d (page %d): unexpected date '%s'".formatted(rowNumber, pageNo, values[6]));
            }
            rows.add(new DeliveryNotification(values[0], values[1], values[2], values[3], values[4], values[5], values[6]));
        }
    }
}
