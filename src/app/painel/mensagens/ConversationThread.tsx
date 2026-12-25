import type { Conversation } from '@/types';

import { ReplyArea } from './ReplyArea';
import { ThreadHeader } from './ThreadHeader';
import { ThreadMessages } from './ThreadMessages';
import type { ThreadModel } from './threadModel';
import { useThreadState } from './threadState';

export function ConversationThread({
  conversation,
  onBack,
  onDelete,
  deleting,
}: {
  conversation: Conversation;
  onBack: () => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const state = useThreadState(conversation);
  const f: ThreadModel = { ...state, onBack, onDelete, deleting };

  return (
    <div className="flex h-full animate-fade-in flex-col overflow-hidden">
      <ThreadHeader f={f} />

      <ThreadMessages f={f} />

      <ReplyArea f={f} />
    </div>
  );
}
