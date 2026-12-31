package com.teampulse.module.library;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.IntConsumer;

/**
 * Second pass for Chinese documents without decisive purpose markers.
 * The packaged examples describe writing styles, never files from user spaces.
 * Model preparation is local, once per class loader. No uploads are retained.
 */
final class PurposeProfiles {
    static final String OTHER = "其他资料";
    static final List<String> LABELS = List.of(
            "需求分析", "设计文档", "交付记录", "测试报告", "会议纪要", "学习笔记", "实验记录", OTHER);
    private static final String RESOURCE = "/library/purpose-examples.tsv";

    // Conservative defaults from holding out each of the three example groups.
    private static final int MIN_CHARS = 24;
    private static final int MIN_PAIRS = 5;
    private static final double MIN_SCORE = 0.065;
    private static final double MIN_LEAD = 0.005;
    private static final double CORRECTION_SCORE = 0.075;
    private static final double CORRECTION_LEAD = 0.010;

    // Referencing the label list alone (e.g. to validate a model response)
    // must not require loading the corpus. An incomplete installation can
    // still accept documents using the original rules.
    private static final class Holder {
        static final PurposeProfiles INSTANCE = init();

        private static PurposeProfiles init() {
            try {
                return load();
            } catch (IllegalStateException ex) {
                System.getLogger(PurposeProfiles.class.getName()).log(
                        System.Logger.Level.WARNING, "Purpose examples unavailable. Using rules only.", ex);
                return null;
            }
        }
    }

    // The two vocabularies contain only the vocabulary of the fixed reference corpus.
    // For each feature keep its squared IDF weight and its per-class contribution.
    private record Feature(double weight, double[] byClass) {}
    private record Example(int label, String text) {}
    private final Vocabulary singles;
    private final Vocabulary pairs;

    private PurposeProfiles(List<Example> examples) {
        int[] counts = new int[LABELS.size()];
        for (var sample : examples) counts[sample.label()]++;
        for (int count : counts) {
            if (count == 0) throw new IllegalStateException("Missing purpose examples");
        }
        singles = build(examples, counts, 1);
        pairs = build(examples, counts, 2);
    }

    private static PurposeProfiles load() {
        var source = PurposeProfiles.class.getResourceAsStream(RESOURCE);
        if (source == null) throw new IllegalStateException("Missing " + RESOURCE);
        var samples = new ArrayList<Example>();
        var seen = new HashSet<String>();
        try (var reader = new BufferedReader(new InputStreamReader(source, StandardCharsets.UTF_8))) {
            for (String line; (line = reader.readLine()) != null;) {
                if (line.isBlank()) continue;
                var fields = line.split("\t", -1);
                int label = LABELS.indexOf(fields[0]);
                if (fields.length != 2 || label < 0 || fields[1].isBlank() || !seen.add(fields[1])) {
                    throw new IllegalStateException("Invalid " + RESOURCE + " row " + (samples.size() + 1));
                }
                samples.add(new Example(label, fields[1]));
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Cannot read " + RESOURCE, ex);
        }
        return new PurposeProfiles(samples);
    }

    private static boolean han(char c) {
        return c >= '\u4e00' && c <= '\u9fff';
    }

    // Encode one or two adjacent Chinese characters without allocating
    // substrings for each position. Separators break pairs.
    private static void terms(String text, int width, IntConsumer consumer) {
        for (int i = width; i <= text.length(); i++) {
            char first = text.charAt(i - width), last = text.charAt(i - 1);
            if (han(first) && han(last)) consumer.accept(width == 1 ? last : (first << 16) | last);
        }
    }

    private record Vocabulary(int width, int[] keys, Feature[] data) {
        // The number of bits depends only on our vocabulary, not document length.
        boolean accumulate(String text, int minimum, double[] scores) {
            var found = new BitSet(keys.length);
            terms(text, width, key -> {
                int index = Arrays.binarySearch(keys, key);
                if (index >= 0) found.set(index);
            });
            if (found.cardinality() < minimum) return false;
            double norm = Math.sqrt(found.stream().mapToDouble(i -> data[i].weight()).sum());
            for (int i = found.nextSetBit(0); i >= 0; i = found.nextSetBit(i + 1)) {
                for (int k = 0; k < scores.length; k++) scores[k] += data[i].byClass()[k] / (2 * norm);
            }
            return true;
        }
    }

    // Binary weighted cosine, averaged over examples of a class. Store the
    // reference-side normalization so a query only needs one pass per width.
    private static Vocabulary build(List<Example> examples, int[] counts, int width) {
        var documents = new ArrayList<Set<Integer>>();
        var frequencies = new HashMap<Integer, Integer>();
        for (var sample : examples) {
            var terms = new HashSet<Integer>();
            terms(sample.text(), width, terms::add);
            documents.add(terms);
            for (int term : terms) frequencies.merge(term, 1, Integer::sum);
        }
        var features = new HashMap<Integer, Feature>();
        frequencies.forEach((term, n) -> features.put(term,
                new Feature(Math.log1p((double) examples.size() / (1 + n)), new double[counts.length])));
        for (int i = 0; i < examples.size(); i++) {
            int label = examples.get(i).label();
            var terms = documents.get(i);
            double norm = Math.sqrt(terms.stream().mapToDouble(t -> features.get(t).weight()).sum());
            if (norm == 0) throw new IllegalStateException("Empty purpose vocabulary");
            for (int term : terms) {
                var f = features.get(term);
                f.byClass()[label] += f.weight() / (norm * counts[label]);
            }
        }
        int[] keys = features.keySet().stream().mapToInt(Integer::intValue).sorted().toArray();
        return new Vocabulary(width, keys, Arrays.stream(keys).mapToObj(features::get).toArray(Feature[]::new));
    }

    static String classify(String text) {
        return classify(text, OTHER);
    }

    static String classify(String text, String fallback) {
        if (text.length() < MIN_CHARS) return fallback;
        var profiles = Holder.INSTANCE;
        if (profiles == null) return fallback;
        double[] scores = new double[LABELS.size()];
        if (!profiles.singles.accumulate(text, MIN_CHARS, scores)
                || !profiles.pairs.accumulate(text, MIN_PAIRS, scores)) return fallback;
        int best = 0;
        double runnerUp = 0;
        for (int k = 1; k < scores.length; k++) {
            if (scores[k] > scores[best]) {
                runnerUp = scores[best];
                best = k;
            } else {
                runnerUp = Math.max(runnerUp, scores[k]);
            }
        }
        boolean correcting = !OTHER.equals(fallback);
        double scoreFloor = correcting ? CORRECTION_SCORE : MIN_SCORE;
        double leadFloor = correcting ? CORRECTION_LEAD : MIN_LEAD;
        return scores[best] >= scoreFloor && scores[best] - runnerUp >= leadFloor
                ? LABELS.get(best) : fallback;
    }
}
