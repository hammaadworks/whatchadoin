import {toast} from '../utils/toast';
import * as React from 'react';
import { useState, useEffect } from 'react';
import { Trash2, X, Globe } from 'lucide-react';
import { moveItemRelativeTo } from '../hooks/useDragReorder';
import OrderControls from './OrderControls';
import ConfirmModal from './ConfirmModal';
import { sanitizeEntities, formatCompactDuration } from '../utils';
import { storageManager } from '../services/storageManager';

export interface QuickTask {
  isPublic?: boolean;
  id: string;
  name: string;
  completed: boolean;
  createdAt?: string;
  completedAt?: string;
}

export default function TasksPane({ isPublicView }: { isPublicView?: boolean }) {
  const [quickTasks, setQuickTasks] = useState<QuickTask[]>(() => {
    return sanitizeEntities<QuickTask>(storageManager.getQuickTasks() as any);
  });
  const [newQuickTask, setNewQuickTask] = useState('');
  const [newTaskPublic, setNewTaskPublic] = useState(true);
  const [confirmConfig, setConfirmConfig] = useState<any>(null);
  const taskInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    storageManager.updateQuickTasks(quickTasks as any);
  }, [quickTasks]);

  useEffect(() => {
    const handleUpdate = () => {
      const tasks = storageManager.getQuickTasks();
      setQuickTasks(sanitizeEntities<QuickTask>(tasks as any));
    };
    window.addEventListener('whatchadoin_quick_tasks_updated', handleUpdate);
    const unsub = storageManager.subscribe((state) => {
      setQuickTasks(sanitizeEntities<QuickTask>(state.tasks.quick as any));
    });
    return () => {
      window.removeEventListener('whatchadoin_quick_tasks_updated', handleUpdate);
      unsub();
    };
  }, []);

  useEffect(() => {
    const handleFabAddTask = () => {
      taskInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => {
        taskInputRef.current?.focus();
      }, 50);
    };
    window.addEventListener('fab:add-task', handleFabAddTask);
    return () => window.removeEventListener('fab:add-task', handleFabAddTask);
  }, []);

  const activeTasks = quickTasks.filter(t => !t.completed && (!isPublicView || t.isPublic || (t.name || '').includes('[public]')));
  const completedTasks = quickTasks.filter(t => t.completed && (!isPublicView || t.isPublic || (t.name || '').includes('[public]')));

  const toggleTask = (id: string) => {
    const now = new Date().toISOString();
    setQuickTasks(quickTasks.map(t => {
      if (t.id !== id) return t;
      const isCompleting = !t.completed;
      return {
        ...t,
        completed: isCompleting,
        completedAt: isCompleting ? (t.completedAt || now) : undefined
      };
    }));
  };

  const deleteTaskAndEdit = (task: QuickTask) => {
    setNewQuickTask(task.name || '');
    setQuickTasks(quickTasks.filter(t => t.id !== task.id));
  };

  const confirmDeleteAllCompleted = () => {
    setConfirmConfig({
      title: 'Delete All Completed Tasks',
      message: 'Clear all finished tasks? You can undo right after.',
      isDanger: true,
      onConfirm: () => {
        const before = quickTasks;
        const n = before.filter(t => t.completed).length;
        setQuickTasks(before.filter(t => !t.completed));
        setConfirmConfig(null);
        toast(`Cleared ${n} finished ${n === 1 ? 'task' : 'tasks'}.`, () => setQuickTasks(before));
      },
      onCancel: () => setConfirmConfig(null)
    });
  };

  const renderTask = (task: QuickTask, idx: number, list: QuickTask[]) => {
    const timeInfo = formatCompactDuration(task.createdAt, task.completedAt, task.completed, task.id);
    
    return (
      <div 
        key={task.id} 
        className={`item-card task-row ${task.completed ? 'scratched' : ''}`}
      >
        <OrderControls
          canMoveUp={idx > 0}
          canMoveDown={idx < list.length - 1}
          onMoveUp={() => setQuickTasks(prev => moveItemRelativeTo(prev, task, list[idx - 1], 'before'))}
          onMoveDown={() => setQuickTasks(prev => moveItemRelativeTo(prev, task, list[idx + 1], 'after'))}
        />
        <input name="auto_field_40" 
          type="checkbox"
          className="checkbox-square"
          checked={task.completed}
          onChange={() => toggleTask(task.id)}
          aria-label={`Done: ${task.name}`}
        />
        <span className="item-title task-title">
          {task.name}
        </span>
        {timeInfo && (
          <span className="meta-text" title={timeInfo.fullText} aria-label={timeInfo.fullText}>
            {timeInfo.isCompleted ? `done in ${timeInfo.formatted}` : `${timeInfo.formatted} ago`}
          </span>
        )}
        {task.completed && (
          <button 
            className="icon-btn tap-target task-delete"
            onClick={() => deleteTaskAndEdit(task)}
            title="Delete"
            aria-label="Delete task"
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="tasks-pane-container">
      <div className="tasks-content-wrapper">
        <div className="task-composer">
        <div className="task-input-wrap">
          <input name="auto_field_41" 
            ref={taskInputRef}
            type="text"
            placeholder="+ Add a new task..."
            value={newQuickTask}
            onChange={(e) => setNewQuickTask(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newQuickTask.trim()) {
                const taskName = newQuickTask.trim();
                setQuickTasks([{ id: crypto.randomUUID(), name: taskName, completed: false, isPublic: newTaskPublic, createdAt: new Date().toISOString() }, ...quickTasks]);
                setNewQuickTask('');
              }
            }}
            className="task-input"
            aria-label="New task"
          />
          {newQuickTask && (
            <button 
              className="icon-btn tap-target task-input-clear"
              onClick={() => setNewQuickTask('')}
              aria-label="Clear"
            >
              <X size={18} />
            </button>
          )}
        </div>
        
        <div className="task-visibility" onClick={() => setNewTaskPublic(!newTaskPublic)}
             title="Public mode (header switch) hides private tasks, for screen sharing">
            <span className={`task-vis-opt ${!newTaskPublic ? 'on' : ''}`}>Private</span>
            <label className="ios-switch" onClick={(e) => e.stopPropagation()}>
                <input 
                    type="checkbox" 
                    id="new-task-public"
                    aria-label="Make this task public"
                    checked={newTaskPublic}
                    onChange={(e) => setNewTaskPublic(e.target.checked)}
                />
                <span className="ios-slider"></span>
            </label>
            <span className={`task-vis-opt ${newTaskPublic ? 'on' : ''}`}>
                <Globe size={12} /> Public
            </span>
            <span className="task-vis-hint">{newTaskPublic ? 'stays visible in Public mode' : 'hidden in Public mode'}</span>
        </div>
        </div>

        {quickTasks.length > 0 ? (
          <div className="tasks-lists">
            <div className="tasks-grid">
              {activeTasks.map((t, idx) => renderTask(t, idx, activeTasks))}
            </div>
            
            {completedTasks.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', margin: '16px 0 8px 0', justifyContent: 'space-between' }}>
                <span style={{ 
                  padding: '0 12px 0 0', 
                  fontSize: '12px', 
                  color: 'var(--text-secondary)',
                  fontWeight: 500
                }}>
                  Completed
                </span>
                <div style={{ flex: 1, height: '1px', background: 'var(--panel-border)' }}></div>
                <button 
                   onClick={confirmDeleteAllCompleted}
                   className="icon-btn"
                   style={{ background: 'none', border: 'none', color: 'var(--danger)', fontSize: '12px', cursor: 'pointer', padding: '4px 8px', fontWeight: 500, opacity: 0.8 }}>
                   Delete all
                </button>
              </div>
            )}
            
            <div className="tasks-grid">
              {completedTasks.map((t, idx) => renderTask(t, idx, completedTasks))}
            </div>
          </div>
        ) : (
          <div className="empty-state">
            <span className="empty-state-title">Nothing to do yet</span>
            <span className="empty-state-body">Quick one-off tasks live here. Type one in the box and press Enter.</span>
          </div>
        )}
      </div>

      {confirmConfig && (
        <ConfirmModal
          title={confirmConfig.title}
          message={confirmConfig.message}
          isDanger={confirmConfig.isDanger}
          onConfirm={confirmConfig.onConfirm}
          onCancel={confirmConfig.onCancel}
          cancelText="Cancel"
          confirmText="Clear finished"
        />
      )}
    </div>
  );
}
