var express = require('express');
var router = express.Router();
const CodegenRecorder = require('../codegen-recorder');
const PlaywrightReplayer = require('../replayer');

// Create a single recorder instance using codegen
const recorder = new CodegenRecorder();

/* GET home page. */
router.get('/', function(req, res, next) {
  res.render('index', { title: 'Playwright Recorder' });
});

/* POST - Start Recording */
router.post('/api/record/start', async function(req, res) {
  try {
    console.log('\n=== API: Start Recording Request ===');
    console.log('Request body:', req.body);

    const { url } = req.body;

    if (!url) {
      console.error('ERROR: URL is missing from request');
      return res.status(400).json({ error: 'URL is required' });
    }

    console.log('Calling recorder.startRecording with URL:', url);
    const result = await recorder.startRecording(url);
    console.log('Result from recorder:', result);

    res.json(result);
  } catch (error) {
    console.error('=== API ERROR: Start Recording ===');
    console.error('Error message:', error.message);
    console.error('Error stack:', error.stack);
    res.status(500).json({ error: error.message });
  }
});

/* POST - Stop Recording */
router.post('/api/record/stop', async function(req, res) {
  try {
    console.log('\n=== API: Stop Recording Request ===');
    const result = await recorder.stopRecording();
    console.log('Stop recording result:', result);
    res.json(result);
  } catch (error) {
    console.error('=== API ERROR: Stop Recording ===');
    console.error('Error message:', error.message);
    console.error('Error stack:', error.stack);
    res.status(500).json({ error: error.message });
  }
});

/* POST - Save Recording */
router.post('/api/record/save', async function(req, res) {
  try {
    const { filename } = req.body;

    if (!filename) {
      return res.status(400).json({ error: 'Filename is required' });
    }

    // First stop recording if still in progress
    const stopResult = await recorder.stopRecording();

    if (!stopResult.success) {
      return res.status(400).json(stopResult);
    }

    const result = await recorder.saveRecording(filename, stopResult.actions);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/* POST - Save Custom Recording (with modified actions) */
router.post('/api/record/save-custom', async function(req, res) {
  try {
    const { filename, actions } = req.body;

    if (!filename || !actions) {
      return res.status(400).json({ error: 'Filename and actions are required' });
    }

    const result = await recorder.saveRecording(filename, actions);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/* GET - Get Current Actions */
router.get('/api/record/actions', async function(req, res) {
  try {
    const status = recorder.getStatus();

    // If recording is done, try to get actions
    if (!status.isRecording && status.outputFile) {
      const result = await recorder.processRecording();
      if (result.success) {
        return res.json({ success: true, actions: result.actions, count: result.actions.length });
      }
    }

    res.json({ success: true, actions: [], count: 0, status: status });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/* POST - Replay Recording */
router.post('/api/replay', async function(req, res) {
  try {
    const { filename, headless, slowMo, screenshot } = req.body;

    if (!filename) {
      return res.status(400).json({ error: 'Filename is required' });
    }

    // Load the recording
    const loadResult = await recorder.loadRecording(filename);

    if (!loadResult.success) {
      return res.status(404).json(loadResult);
    }

    // Replay it
    const replayer = new PlaywrightReplayer();
    const result = await replayer.replay(loadResult.actions, {
      headless: headless || false,
      slowMo: slowMo || 500,
      screenshot: screenshot || false
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/* POST - Replay from Actions */
router.post('/api/replay/actions', async function(req, res) {
  try {
    const { actions, headless, slowMo, screenshot } = req.body;

    if (!actions || !Array.isArray(actions)) {
      return res.status(400).json({ error: 'Actions array is required' });
    }

    const replayer = new PlaywrightReplayer();
    const result = await replayer.replay(actions, {
      headless: headless || false,
      slowMo: slowMo || 500,
      screenshot: screenshot || false
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/* GET - List Recordings */
router.get('/api/recordings', async function(req, res) {
  try {
    const fs = require('fs').promises;
    const path = require('path');
    const recordingsDir = path.join(__dirname, '../recordings');

    try {
      const files = await fs.readdir(recordingsDir);
      const recordings = files
        .filter(f => f.endsWith('.json'))
        .map(f => f.replace('.json', ''));

      res.json({ success: true, recordings });
    } catch (err) {
      res.json({ success: true, recordings: [] });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
