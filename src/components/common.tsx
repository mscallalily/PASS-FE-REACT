import type { Paginated } from '../types';

/** Laravel "simple-default" pagination: Previous / Next only when there is more than one page. */
export function Pager({ page, onPage }: { page: Paginated<unknown>; onPage: (n: number) => void }) {
  if (page.last_page <= 1) return null;
  return (
    <div className="pager">
      <nav>
        {page.prev_page_url ? <a href="#" rel="prev" onClick={(e) => { e.preventDefault(); onPage(page.current_page - 1); }}>« Previous</a> : <span className="muted">« Previous</span>}
        {page.next_page_url ? <a href="#" rel="next" onClick={(e) => { e.preventDefault(); onPage(page.current_page + 1); }}>Next »</a> : <span className="muted">Next »</span>}
      </nav>
    </div>
  );
}

export const Err = ({ messages }: { messages?: string[] }) => (messages?.length ? <div className="err">{messages[0]}</div> : null);

export const LoadError = ({ message }: { message: string }) => <div className="warn" role="alert">{message}</div>;
