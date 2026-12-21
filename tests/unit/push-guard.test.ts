import { describe, it, expect } from 'vitest';
// The PreToolUse hook is plain ESM under .claude/: it runs only when invoked directly, so importing it is side-effect-free.
import { decide } from '../../.claude/hooks/push-guard.js';

const verdict = (command: string) => decide(command)?.decision ?? null;

describe('push guard', () => {
  it('lets commands that push nothing through', () => {
    expect(verdict('git status')).toBeNull();
    expect(verdict('git commit -m "push later"')).toBeNull();
    expect(verdict('echo git push')).toBeNull();
  });

  it('asks the user for a push to a claude/* branch', () => {
    expect(verdict('git push -u origin claude/admiring-maxwell-e03iea')).toBe('ask');
    expect(verdict('git push origin HEAD:claude/fix')).toBe('ask');
    expect(verdict('git push origin +claude/fix:refs/heads/claude/fix')).toBe('ask');
    expect(verdict('git -C /repo push origin claude/a claude/b')).toBe('ask');
    expect(verdict('git push --force-with-lease origin claude/fix')).toBe('ask');
    expect(verdict('npm test && git push -u origin claude/fix')).toBe('ask');
  });

  it('refuses a push to any other branch', () => {
    expect(verdict('git push origin master')).toBe('deny');
    expect(verdict('git push origin dev')).toBe('deny');
    expect(verdict('git push origin claude/fix:master')).toBe('deny');
    expect(verdict('git push origin claude/fix dev')).toBe('deny');
    expect(verdict('git push origin claude/fix && git push origin dev')).toBe('deny');
  });

  it('refuses a push that names no branch or pushes them all', () => {
    expect(verdict('git push')).toBe('deny');
    expect(verdict('git push origin')).toBe('deny');
    expect(verdict('git push -u origin')).toBe('deny');
    expect(verdict('git push --all origin')).toBe('deny');
    expect(verdict('git push --mirror origin')).toBe('deny');
    expect(verdict('git push --tags origin claude/fix')).toBe('deny');
  });

  it('does not take a redirection for a branch', () => {
    expect(verdict('git push -u origin claude/fix 2>&1 | tail -5')).toBe('ask');
    expect(verdict('git push origin claude/fix > out.log')).toBe('ask');
    expect(verdict('git push origin 2>&1')).toBe('deny');
  });

  it('does not take an option value for a branch', () => {
    expect(verdict('git push -o ci.skip origin')).toBe('deny');
    expect(verdict('git push -o ci.skip origin claude/fix')).toBe('ask');
  });
});
