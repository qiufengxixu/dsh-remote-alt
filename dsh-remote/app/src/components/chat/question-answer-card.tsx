/**
 * A completed `ask_user_question`: the desktop renders the asked questions and
 * the user's answers in a trailing user bubble. The answer is stored only
 * inside the tool result, so it must be drawn from the normalized transcript
 * instead of hoping for a `user/message` that DSH never sends.
 */
import { View } from 'react-native';

import type { TranscriptItem } from '../../lib/transcript';
import { Message, MessageContent } from '../message';
import { MessageBubble, MessageBubbleText } from '../message-bubble';
import { formatClock } from './format';
import { Text } from '../../primitives/text';

type QuestionItem = Extract<TranscriptItem, { kind: 'question' }>;

export function QuestionAnswerCard({ item }: { item: QuestionItem }) {
  const time = formatClock(item.time);
  return (
    <Message from="user" animateIn={false} className="w-full px-4">
      <MessageContent className="items-end">
        <MessageBubble
          variant="solid"
          align="end"
          className="max-w-[86%]"
          contentClassName="gap-1.5 px-3.5 py-2.5"
        >
          {item.questions.map((question, index) => (
            <View key={question.id + '-' + index} className="gap-0.5">
              {question.header !== undefined ? (
                <Text className="text-[11px] leading-4 text-foreground/60">{question.header}</Text>
              ) : null}
              {question.question.trim().length > 0 ? (
                <Text className="text-xs leading-5 text-foreground/70">{question.question}</Text>
              ) : null}
              {question.answers.length > 0 ? (
                question.answers.map((answer, answerIndex) => (
                  <MessageBubbleText key={answerIndex} selectable className="font-medium">
                    {answer}
                  </MessageBubbleText>
                ))
              ) : (
                <MessageBubbleText className="opacity-60">未回答</MessageBubbleText>
              )}
            </View>
          ))}
        </MessageBubble>
        {time ? <Text className="text-[10px] text-muted/70">{time}</Text> : null}
      </MessageContent>
    </Message>
  );
}
