import { Request, Response, Router } from 'express';
import { mockStudies, mockSeries, mockInstances, generateDicomPixelData } from './mockData';
import { createHandshake, serializeHandshake } from './types';

const router = Router();

const BOUNDARY = 'dicom-bulk-data-boundary-1234567890';

router.get('/studies', (req: Request, res: Response) => {
  const includeField = req.query.includefield as string | undefined;
  const studies = mockStudies.map((study) => ({
    '00080020': { vr: 'DA', Value: [study.date] },
    '00080050': { vr: 'SH', Value: [study.id] },
    '00080061': { vr: 'CS', Value: ['CT', 'CR'] },
    '00100010': { vr: 'PN', Value: [{ Alphabetic: study.patientName }] },
    '00100020': { vr: 'LO', Value: [study.patientId] },
    '0020000D': { vr: 'UI', Value: [study.uid] },
    '00201206': { vr: 'IS', Value: [study.seriesCount.toString()] },
  }));
  res.json(studies);
});

router.get('/studies/:studyUid/series', (req: Request, res: Response) => {
  const studyUid = req.params.studyUid;
  const seriesList = mockSeries[studyUid] || [];
  const result = seriesList.map((series) => ({
    '00080060': { vr: 'CS', Value: [series.modality] },
    '0008103E': { vr: 'LO', Value: [series.description] },
    '0020000E': { vr: 'UI', Value: [series.uid] },
    '00200011': { vr: 'IS', Value: [series.number?.toString() || '1'] },
    '00201209': { vr: 'IS', Value: [series.instanceCount.toString()] },
  }));
  res.json(result);
});

router.get('/studies/:studyUid/series/:seriesUid/instances', (req: Request, res: Response) => {
  const seriesUid = req.params.seriesUid;
  const instances = mockInstances[seriesUid] || [];
  const result = instances.map((instance) => ({
    '00200013': { vr: 'IS', Value: [instance.number?.toString() || '1'] },
    '00280010': { vr: 'US', Value: [instance.rows] },
    '00280011': { vr: 'US', Value: [instance.columns] },
    '00280101': { vr: 'US', Value: [instance.bitsStored] },
    '00080018': { vr: 'UI', Value: [instance.uid] },
  }));
  res.json(result);
});

router.get('/studies/:studyUid/series/:seriesUid/instances/:instanceUid/bulkdata/7FE00010', async (req: Request, res: Response) => {
  try {
    const seriesUid = req.params.seriesUid;
    const instances = mockInstances[seriesUid] || [];
    const instanceIndex = instances.findIndex((i) => i.uid === req.params.instanceUid);

    if (instanceIndex === -1) {
      res.status(404).send('Instance not found');
      return;
    }

    const instance = instances[instanceIndex];
    const rows = instance.rows || 512;
    const columns = instance.columns || 512;

    const pixelData = generateDicomPixelData(rows, columns, instanceIndex, instances.length);

    const handshake = serializeHandshake(createHandshake());
    const headerLength = Buffer.alloc(4);
    headerLength.writeUInt32BE(handshake.length, 0);

    const totalLength = 4 + handshake.length + pixelData.length;
    const fullResponse = Buffer.concat([headerLength, handshake, pixelData], totalLength);

    const rangeHeader = req.headers.range;

    if (rangeHeader) {
      const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
      if (rangeMatch) {
        const startStr = rangeMatch[1];
        const endStr = rangeMatch[2];
        const start = startStr ? parseInt(startStr, 10) : 0;
        const end = endStr ? parseInt(endStr, 10) : totalLength - 1;

        if (start >= totalLength || end >= totalLength || start > end) {
          res.setHeader('Content-Range', `bytes */${totalLength}`);
          res.status(416).send('Range Not Satisfiable');
          return;
        }

        const chunk = fullResponse.slice(start, end + 1);
        const chunkSize = chunk.length;

        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', chunkSize.toString());
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('X-Transfer-Syntax', '1.2.840.10008.1.2.1');
        res.setHeader('X-BulkData-Length', pixelData.length.toString());
        res.setHeader('X-Handshake-Length', handshake.length.toString());
        res.setHeader('X-Total-Length', totalLength.toString());
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

        res.status(206);

        const streamChunkSize = 64 * 1024;
        let offset = 0;

        const sendChunk = () => {
          if (offset < chunk.length) {
            const sendEnd = Math.min(offset + streamChunkSize, chunk.length);
            const sendChunkData = chunk.slice(offset, sendEnd);
            const canWrite = res.write(sendChunkData);
            offset = sendEnd;

            if (canWrite) {
              setImmediate(sendChunk);
            } else {
              res.once('drain', sendChunk);
            }
          } else {
            res.end();
          }
        };

        setImmediate(sendChunk);
        return;
      }
    }

    res.setHeader('Content-Type', `multipart/related; type="application/octet-stream"; boundary="${BOUNDARY}"`);
    res.setHeader('Content-Length', totalLength.toString());
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Transfer-Syntax', '1.2.840.10008.1.2.1');
    res.setHeader('X-BulkData-Length', pixelData.length.toString());
    res.setHeader('X-Handshake-Length', handshake.length.toString());
    res.setHeader('X-Total-Length', totalLength.toString());
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

    res.status(200);

    const streamChunkSize = 128 * 1024;
    let offset = 0;
    let isAborted = false;

    req.on('aborted', () => {
      isAborted = true;
    });

    res.on('close', () => {
      isAborted = true;
    });

    const sendChunk = () => {
      if (isAborted) {
        return;
      }

      if (offset < fullResponse.length) {
        const sendEnd = Math.min(offset + streamChunkSize, fullResponse.length);
        const sendChunkData = fullResponse.slice(offset, sendEnd);
        const canWrite = res.write(sendChunkData, (err) => {
          if (err) {
            console.error('Stream write error:', err);
            isAborted = true;
          }
        });
        offset = sendEnd;

        if (canWrite && !isAborted) {
          setImmediate(sendChunk);
        } else if (!isAborted) {
          res.once('drain', sendChunk);
        }
      } else {
        if (!isAborted) {
          res.end();
        }
      }
    };

    setImmediate(sendChunk);
  } catch (error) {
    console.error('Bulk data error:', error);
    if (!res.headersSent) {
      res.status(500).json({
        error: 'Failed to retrieve bulk data',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
});

router.get('/studies/:studyUid/series/:seriesUid/instances/:instanceUid', (req: Request, res: Response) => {
  const seriesUid = req.params.seriesUid;
  const instances = mockInstances[seriesUid] || [];
  const instance = instances.find((i) => i.uid === req.params.instanceUid);

  if (!instance) {
    res.status(404).send('Instance not found');
    return;
  }

  const result = {
    '00200013': { vr: 'IS', Value: [instance.number?.toString() || '1'] },
    '00280010': { vr: 'US', Value: [instance.rows] },
    '00280011': { vr: 'US', Value: [instance.columns] },
    '00280100': { vr: 'US', Value: [16] },
    '00280101': { vr: 'US', Value: [instance.bitsStored] },
    '00280102': { vr: 'US', Value: [0] },
    '00280103': { vr: 'US', Value: [0] },
    '00080018': { vr: 'UI', Value: [instance.uid] },
    '7FE00010': {
      vr: 'OW',
      BulkDataURI: `/studies/${req.params.studyUid}/series/${seriesUid}/instances/${instance.uid}/bulkdata/7FE00010`,
    },
  };

  res.json(result);
});

export default router;
