import { CommonModule } from '@angular/common';
import { Component, EventEmitter, OnDestroy, OnInit, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GiphyService } from '../../core/services/giphy.service';
import { GifAttachment } from '../../core/models';

/**
 * Sélecteur de GIFs Giphy, au-dessus du compositeur.
 *
 * Affiche d'abord les GIFs en tendance, puis les résultats de la
 * recherche tapée (2 lettres minimum, 300 ms de délai). Un clic sur un
 * GIF l'envoie comme message (avec le texte en cours de saisie, s'il
 * y en a un). Fermeture par la croix ou Échap.
 */
@Component({
  selector: 'app-gif-picker',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './gif-picker.component.html',
  styleUrl: './gif-picker.component.scss',
})
export class GifPickerComponent implements OnInit, OnDestroy {
  private readonly giphyService = inject(GiphyService);

  /** GIF choisi par l'utilisateur : le parent l'envoie comme message. */
  @Output() gifSelected = new EventEmitter<GifAttachment>();
  /** Fermeture du sélecteur (croix, Échap). */
  @Output() closed = new EventEmitter<void>();

  query = '';
  gifs = signal<GifAttachment[]>([]);
  loading = signal(false);

  private searchId = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  async ngOnInit(): Promise<void> {
    this.loading.set(true);
    this.gifs.set(await this.giphyService.trending());
    this.loading.set(false);
  }

  ngOnDestroy(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
  }

  /** Recherche avec un petit délai, pour ne pas appeler l'API à chaque frappe. */
  onQueryInput(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(async () => {
      const id = ++this.searchId;
      this.loading.set(true);
      const results =
        this.query.trim().length < 2
          ? await this.giphyService.trending()
          : await this.giphyService.search(this.query);
      // Une recherche plus récente a pu démarrer entre-temps : on ignore
      // les résultats périmés, sinon la liste afficherait une ancienne frappe.
      if (id !== this.searchId) return;
      this.gifs.set(results);
      this.loading.set(false);
    }, 300);
  }

  onSearchKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }

  select(gif: GifAttachment): void {
    this.gifSelected.emit(gif);
  }

  close(): void {
    this.closed.emit();
  }
}
