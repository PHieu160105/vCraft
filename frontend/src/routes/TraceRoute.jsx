import React from 'react';
import { useParams } from 'react-router-dom';
import { TraceLanding } from '../TraceLanding';
import { useLoad } from '../shared';

export default function TraceRoute() {
  const { id } = useParams();
  const state = useLoad('/trace/' + id);
  return (
    <TraceLanding
      batch={state.data}
      batchId={id}
      loading={state.loading}
      error={state.error}
      onRetry={state.reload}
    />
  );
}
