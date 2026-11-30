#!/usr/bin/env python3
"""
Unit tests for Heidi RTT CH-LTE Pipeline & Dataset
==================================================

Validates:
  1. Exact character span matches: human_english[start:end] == ref_text and ai_english[start:end] == ai_text.
  2. All 8 dimensions evaluated independently per passage.
  3. Feature-presence dimensions return score: null (NEVER 0) when not applicable.
  4. Pilot passages (ch01-a001, ch01-a002, ch01-a028) have rich phrase-level evidence.
  5. Paraphrases and synonyms are preserved/changed, not misclassified as lost/added.
"""

import json
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_PATH = os.path.join(HERE, '..', 'src', 'assets', 'data', 'heidi_rtt_literary_analysis.json')


class TestHeidiRttPipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(DATA_PATH, 'r', encoding='utf-8') as f:
            cls.data = json.load(f)

    def test_schema_metadata(self):
        self.assertEqual(self.data['schema'], 'heidi-rtt-literary-analysis-v1')
        self.assertEqual(self.data['project_id'], 'heidi')
        self.assertIn('Elisabeth P. Stork', self.data['reference_edition'])
        self.assertGreaterEqual(self.data['evaluated_passages'], 430)

    def test_pilot_passages_exist(self):
        passages = self.data['passages']
        for pid in ['ch01-a001', 'ch01-a002', 'ch01-a028']:
            self.assertIn(pid, passages, f"Passage {pid} must be in RTT dataset")
            p = passages[pid]
            self.assertEqual(p['status'], 'evaluated')
            self.assertTrue(len(p['human_english']) > 0)
            self.assertTrue(len(p['ai_english']) > 0)
            self.assertEqual(len(p['dimensions']), 8)
            self.assertGreater(len(p['evidence']), 0)

    def test_exact_character_spans(self):
        for pid, p in self.data['passages'].items():
            human_text = p['human_english']
            ai_text = p['ai_english']
            for ev in p['evidence']:
                eid = ev['evidence_id']
                ref_span = ev.get('reference_span')
                ref_phrase = ev.get('reference_phrase')
                if ref_span and ref_phrase:
                    actual = human_text[ref_span['start']:ref_span['end']]
                    self.assertEqual(
                        actual, ref_phrase,
                        f"[{eid}] Human span mismatch: expected {repr(ref_phrase)}, got {repr(actual)}"
                    )
                    self.assertEqual(actual, ref_span['text'])

                ai_span = ev.get('ai_span')
                ai_phrase = ev.get('ai_phrase')
                if ai_span and ai_phrase:
                    actual = ai_text[ai_span['start']:ai_span['end']]
                    self.assertEqual(
                        actual, ai_phrase,
                        f"[{eid}] AI span mismatch: expected {repr(ai_phrase)}, got {repr(actual)}"
                    )
                    self.assertEqual(actual, ai_span['text'])

    def test_inapplicable_dimensions_return_null(self):
        # Narration-only passages must have voice score == null
        p1 = self.data['passages']['ch01-a001']
        voice1 = p1['dimensions']['voice']
        self.assertIsNone(voice1['score'], "Narration passage voice score must be null (NEVER 0)")
        self.assertEqual(voice1['status'], 'not_applicable')

    def test_ch01_a001_evidence_details(self):
        p1 = self.data['passages']['ch01-a001']
        sem = p1['dimensions']['semantic']
        self.assertIsNotNone(sem['score'])
        self.assertGreaterEqual(sem['score'], 70)
        # Check that 'footpath leads' is preserved
        footpath = next(
            (e for e in p1['evidence'] if e['reference_phrase'] and 'footpath leads' in e['reference_phrase']),
            None
        )
        self.assertIsNotNone(footpath)
        self.assertEqual(footpath['category'], 'preserved')

    def test_ch01_a028_dialogue_voice(self):
        p28 = self.data['passages']['ch01-a028']
        voice28 = p28['dimensions']['voice']
        self.assertIsNotNone(voice28['score'], "Dialogue passage voice score should be evaluated")
        self.assertEqual(voice28['status'], 'evaluated')
        # Check omission/addition of 'terrible'
        terrible = next(
            (e for e in p28['evidence'] if e['reference_phrase'] == 'terrible'),
            None
        )
        self.assertIsNotNone(terrible)
        self.assertEqual(terrible['category'], 'lost')


if __name__ == '__main__':
    unittest.main()
