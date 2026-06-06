import React from 'react';
import { Study, Series, Instance } from '../types';

interface StudyBrowserProps {
  studies: Study[];
  series: Record<string, Series[]>;
  instances: Record<string, Instance[]>;
  selectedStudy: string | null;
  selectedSeries: string | null;
  selectedInstance: string | null;
  onSelectStudy: (uid: string) => void;
  onSelectSeries: (uid: string) => void;
  onSelectInstance: (uid: string) => void;
}

export const StudyBrowser: React.FC<StudyBrowserProps> = ({
  studies,
  series,
  instances,
  selectedStudy,
  selectedSeries,
  selectedInstance,
  onSelectStudy,
  onSelectSeries,
  onSelectInstance,
}) => {
  return (
    <div
      style={{
        width: '300px',
        backgroundColor: '#1a1a2e',
        borderRight: '1px solid #333',
        overflowY: 'auto',
        height: '100vh',
      }}
    >
      <div
        style={{
          padding: '16px',
          borderBottom: '1px solid #333',
        }}
      >
        <h2
          style={{
            color: '#fff',
            fontSize: '16px',
            margin: 0,
            fontWeight: 600,
          }}
        >
          医学影像查看器
        </h2>
      </div>

      <div style={{ padding: '8px' }}>
        <div
          style={{
            color: '#888',
            fontSize: '12px',
            padding: '8px',
            textTransform: 'uppercase',
            letterSpacing: '1px',
          }}
        >
          Studies
        </div>

        {studies.map((study) => (
          <div key={study.uid}>
            <div
              onClick={() => onSelectStudy(study.uid)}
              style={{
                padding: '12px',
                cursor: 'pointer',
                borderRadius: '4px',
                marginBottom: '4px',
                backgroundColor: selectedStudy === study.uid ? '#3a3a5e' : 'transparent',
                transition: 'background-color 0.2s',
              }}
              onMouseEnter={(e) => {
                if (selectedStudy !== study.uid) {
                  e.currentTarget.style.backgroundColor = '#2a2a4e';
                }
              }}
              onMouseLeave={(e) => {
                if (selectedStudy !== study.uid) {
                  e.currentTarget.style.backgroundColor = 'transparent';
                }
              }}
            >
              <div style={{ color: '#fff', fontSize: '13px', fontWeight: 500 }}>
                {study.patientName || 'Unknown Patient'}
              </div>
              <div style={{ color: '#888', fontSize: '11px', marginTop: '4px' }}>
                ID: {study.patientId || 'N/A'}
              </div>
              <div style={{ color: '#888', fontSize: '11px' }}>
                {study.date} | {study.seriesCount} series
              </div>
            </div>

            {selectedStudy === study.uid && series[study.uid] && (
              <div style={{ paddingLeft: '16px' }}>
                <div
                  style={{
                    color: '#888',
                    fontSize: '11px',
                    padding: '8px 8px 4px',
                    textTransform: 'uppercase',
                    letterSpacing: '1px',
                  }}
                >
                  Series
                </div>
                {series[study.uid].map((s) => (
                  <div key={s.uid}>
                    <div
                      onClick={() => onSelectSeries(s.uid)}
                      style={{
                        padding: '10px 12px',
                        cursor: 'pointer',
                        borderRadius: '4px',
                        marginBottom: '2px',
                        backgroundColor: selectedSeries === s.uid ? '#3a3a5e' : 'transparent',
                        transition: 'background-color 0.2s',
                      }}
                      onMouseEnter={(e) => {
                        if (selectedSeries !== s.uid) {
                          e.currentTarget.style.backgroundColor = '#2a2a4e';
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (selectedSeries !== s.uid) {
                          e.currentTarget.style.backgroundColor = 'transparent';
                        }
                      }}
                    >
                      <div style={{ color: '#ddd', fontSize: '12px' }}>
                        <span style={{ color: '#4caf50', fontWeight: 600 }}>[{s.modality}]</span>{' '}
                        {s.description || `Series ${s.number}`}
                      </div>
                      <div style={{ color: '#666', fontSize: '11px', marginTop: '2px' }}>
                        {s.instanceCount} instances
                      </div>
                    </div>

                    {selectedSeries === s.uid && instances[s.uid] && (
                      <div style={{ paddingLeft: '16px' }}>
                        <div
                          style={{
                            color: '#888',
                            fontSize: '10px',
                            padding: '4px 8px',
                            textTransform: 'uppercase',
                            letterSpacing: '1px',
                          }}
                        >
                          Instances
                        </div>
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(4, 1fr)',
                            gap: '2px',
                            padding: '4px',
                          }}
                        >
                          {instances[s.uid].map((inst, idx) => (
                            <div
                              key={inst.uid}
                              onClick={() => onSelectInstance(inst.uid)}
                              style={{
                                aspectRatio: '1',
                                backgroundColor:
                                  selectedInstance === inst.uid ? '#4caf50' : '#333',
                                borderRadius: '2px',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: '#fff',
                                fontSize: '10px',
                                transition: 'background-color 0.2s',
                              }}
                              onMouseEnter={(e) => {
                                if (selectedInstance !== inst.uid) {
                                  e.currentTarget.style.backgroundColor = '#444';
                                }
                              }}
                              onMouseLeave={(e) => {
                                if (selectedInstance !== inst.uid) {
                                  e.currentTarget.style.backgroundColor = '#333';
                                }
                              }}
                            >
                              {idx + 1}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div style={{ padding: '16px', borderTop: '1px solid #333', marginTop: 'auto' }}>
        <div style={{ color: '#666', fontSize: '11px', textAlign: 'center' }}>
          DICOM Viewer v1.0
        </div>
      </div>
    </div>
  );
};
